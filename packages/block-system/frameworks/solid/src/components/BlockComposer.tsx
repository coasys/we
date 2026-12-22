import type { BlockComposerProps, ContentBlock, ContentDocument, MentionCandidate } from '@we/block-shared';
import {
  collectKeys,
  contentToLine,
  decodeEditorState,
  emptyContent,
  getRegisteredBlockEntities,
  type PostLoaded,
  postLoaded,
  registerCoreBlocks,
  resolveExpressionAddresses,
  saveComposition,
} from '@we/block-shared';
import type { ColumnProps } from '@we/components/solid';
import { Column } from '@we/components/solid';
import { gapCursor } from 'prosemirror-gapcursor';
import { history } from 'prosemirror-history';
import type { Schema } from 'prosemirror-model';
import { EditorState, NodeSelection, type Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { createEffect, createSignal, on, onCleanup, onMount, Show, untrack, useContext } from 'solid-js';
import { Portal } from 'solid-js/web';

import { registerCoreBlockComponents } from '../core-block-components';
import type { CollabSession } from '../editor/collab';
import { collabPlugins, seedSession, sessionKeys } from '../editor/collab';
import { menuTypeOf, toggleChecked, transformBlock } from '../editor/commands';
import type { EditorContext } from '../editor/context';
import { contentToDoc, docToContent } from '../editor/converter';
import { nodeViewsFor } from '../editor/nodeViews';
import { blockChromePlugin } from '../editor/plugins/blockChrome';
import { BlockHandles } from '../editor/plugins/blockHandles';
import { FormattingToolbar } from '../editor/plugins/formattingToolbar';
import { composerInputRules } from '../editor/plugins/inputRules';
import { baseKeymapPlugin, compactKeymap, composerKeymap } from '../editor/plugins/keymap';
import { linksPlugin } from '../editor/plugins/links';
import { MentionMenu, mentionsPlugin } from '../editor/plugins/mentions';
import { placeholdersPlugin } from '../editor/plugins/placeholders';
import { slashCommandPlugin } from '../editor/plugins/slashCommand';
import { createBlockSchema, customNodeName, MENTION_NODE, UNKNOWN_NODE } from '../editor/schema';
import { DisplayOverridesContext } from './BlockDisplayOverrides';
import { useBlockHost } from './BlockHost';
import BlockMenu from './BlockMenu';
import { MentionCard } from './MentionCard';

registerCoreBlocks();
registerCoreBlockComponents();

/** The custom block types the registry knows, for building a schema. */
function registeredCustomTypes(): string[] {
  const types = new Set<string>();
  for (const reg of getRegisteredBlockEntities()) for (const t of reg.nodeTypes) types.add(t);
  types.delete('root');
  types.delete('collection');
  types.delete('block');
  return [...types];
}

let cachedSchema: { key: string; schema: Schema } | null = null;

/** One schema per set of registered types — rebuilt only when a block type is registered later. */
export function getBlockSchema(): Schema {
  const types = registeredCustomTypes().sort();
  const key = types.join(',');
  if (!cachedSchema || cachedSchema.key !== key) cachedSchema = { key, schema: createBlockSchema(types) };
  return cachedSchema.schema;
}

/** Custom node names a schema has — the ones that get a node view. */
function customNodeNames(schema: Schema): string[] {
  return Object.values(schema.nodes)
    .filter(
      (t) =>
        t.isAtom && t.name !== MENTION_NODE && t.name !== UNKNOWN_NODE && t.name !== 'hard_break' && t.name !== 'text',
    )
    .map((t) => t.name);
}

type Props = Omit<BlockComposerProps, 'ax' | 'ay'> & Pick<ColumnProps, 'ax' | 'ay'>;

/**
 * The composer: one ProseMirror document per composition, blocks as nodes, WE's chrome as plugins
 * and overlays. Same props and the same pull-based save handshake as before — templates do not
 * notice the editor changed.
 *
 * @superclass DesignSystemElement
 */
export function BlockComposer(props: Props) {
  const host = useBlockHost();
  const overrides = useContext(DisplayOverridesContext);

  let mountEl: HTMLDivElement | undefined;
  const [view, setView] = createSignal<EditorView | null>(null);
  const [version, setVersion] = createSignal(0);
  const [activeDom, setActiveDom] = createSignal<HTMLElement | null>(null);
  const [menu, setMenu] = createSignal<{ pos: number; anchor: { top: number; left: number }; nodeType: string } | null>(
    null,
  );
  const [linkPrompt, setLinkPrompt] = createSignal(false);

  /** Keys of the blocks that were loaded — what a save reports as its base. */
  let baseKeys: string[] = [];
  /**
   * The post an edit saves over, as it was loaded — so the save can tell that somebody else saved in
   * between. Read beside the document, for an edit only.
   */
  let loaded: PostLoaded | undefined;
  /** The document as loaded, for change detection; null until something is loaded. */
  let baseline: string | null = null;
  let dirty = false;

  const mentions = (): MentionCandidate[] => props.mentions ?? host.mentions();

  const ctx: EditorContext = {
    view,
    version,
    activeDom,
    mentions,
    displayOverrides: overrides,
    openBlockMenu: (pos, anchor) => {
      const v = view();
      const node = v?.state.doc.nodeAt(pos);
      if (!v || !node) return;
      setMenu({ pos, anchor, nodeType: menuTypeOf(node) });
    },
    requestLink: () => setLinkPrompt(true),
  };

  /** Whether the document holds nothing an author would mind losing: at most one empty paragraph. */
  function isEmptyDocument(v: EditorView): boolean {
    const { doc } = v.state;
    if (doc.textContent.trim() !== '') return false;
    return (
      doc.childCount === 0 ||
      (doc.childCount === 1 && doc.firstChild!.type.name === 'paragraph' && doc.firstChild!.content.size === 0)
    );
  }

  function checkDirty(v: EditorView) {
    if (!props.onDirtyChange || dirty) return;
    const changed = baseline === null ? !isEmptyDocument(v) : JSON.stringify(v.state.doc.toJSON()) !== baseline;
    if (changed) {
      dirty = true;
      props.onDirtyChange(true);
    }
  }

  function rebase(v: EditorView) {
    baseline = JSON.stringify(v.state.doc.toJSON());
    if (dirty) {
      dirty = false;
      props.onDirtyChange?.(false);
    }
  }

  /**
   * The live session, when this composer was asked to `collaborate` and the host can provide one.
   * With a session the document is the session's: the editor renders the shared fragment, every
   * edit is an update to it, and the models are written from it on save. Decided once, because the
   * editor below is built around whichever document this is.
   */
  const session: CollabSession | null = untrack(() => (props.collaborate ? host.collab(props.collaborate) : null));

  function save() {
    const v = view();
    if (!v) return;
    const document: ContentDocument = {
      _type: 'document',
      blocks: docToContent(v.state.doc),
      // In a session the base is what the *session* knows — the ids in the shared fragment, which
      // is everything every participant brought in. Not an empty base: that would classify a block
      // added by a peer outside the session as one this document deleted. See `sessionKeys`.
      base: session ? sessionKeys(session) : baseKeys,
    };
    if (props.onSave) props.onSave(document);
    else if (host.writes) void write(document);
    else console.error('BlockComposer: no onSave callback provided, and nothing here to write a post with.');
  }

  /** Whether a save is on its way, so a second press does not write the post twice. */
  let writing = false;

  /**
   * Write the post — a new one, or an edit of `post` — through the host's operations (see
   * `saveComposition`). What the person wrote stays in the composer until the save lands.
   */
  async function write(document: ContentDocument) {
    const writes = host.writes!;
    const dataset = props.dataset ?? host.dataset();
    if (!dataset) {
      writes.say('Open a space to save this.', 'error');
      props.onSaveFailed?.('Open a space to save this.');
      return;
    }
    if (writing) return;
    writing = true;
    try {
      const post = props.post;
      const outcome = await saveComposition(
        dataset,
        document,
        {
          ...(props.kind ? { kind: props.kind } : {}),
          ...(props.container ? { container: props.container } : {}),
          ...(props.respondsTo ? { respondsTo: props.respondsTo } : {}),
          ...(post ? { post } : {}),
          // In a session the edit is the session's, changing all along: there is no "since I loaded it".
          ...(post && !session && loaded ? { loaded } : {}),
        },
        writes,
      );
      if ('failed' in outcome) {
        props.onSaveFailed?.(outcome.failed);
        return;
      }
      // What this composer has now is what is stored, for the next save to compare with.
      if (post && !session) loaded = await postLoaded(dataset, post).catch(() => undefined);
      props.onSaved?.(outcome.saved);
    } finally {
      writing = false;
    }
  }

  /**
   * Send the line, in compact mode, and start the next one empty — see `compact` on the props.
   *
   * Flattened to one block whatever was typed or pasted: a line is one record. An empty line sends
   * nothing, so Enter in an empty box is not a message.
   */
  function submit(): boolean {
    const v = view();
    if (!v) return true;
    const line = contentToLine(docToContent(v.state.doc));
    if (!line.text.trim()) return true;
    props.onSubmit?.({ text: line.text, marks: line.marks });
    const schema = v.state.schema;
    v.updateState(EditorState.create({ schema, doc: contentToDoc(schema, emptyContent()), plugins: v.state.plugins }));
    setVersion((n) => n + 1);
    return true;
  }

  function plugins(schema: Schema): Plugin[] {
    if (props.compact) {
      return [
        // First, so Enter chooses a person while the `@` menu is open rather than sending.
        mentionsPlugin(),
        compactKeymap(schema, submit),
        composerKeymap(schema, { requestLink: ctx.requestLink }),
        baseKeymapPlugin(),
        history(),
        linksPlugin(),
        placeholdersPlugin(props.placeholder ?? 'Write a message…'),
      ];
    }
    return [
      mentionsPlugin(),
      slashCommandPlugin(ctx),
      composerInputRules(schema),
      composerKeymap(schema, { requestLink: ctx.requestLink }),
      baseKeymapPlugin(),
      // A session's undo is the session's — local history would undo other people's edits.
      ...(session ? collabPlugins(session, host.collabUser()) : [history()]),
      gapCursor(),
      linksPlugin(),
      blockChromePlugin(),
      placeholdersPlugin(undefined, props.placeholder),
    ];
  }

  async function load(v: EditorView, input: BlockComposerProps['editorState']) {
    const schema = v.state.schema;
    let blocks: ContentBlock[] = input === undefined ? emptyContent() : (decodeEditorState(input) ?? emptyContent());
    const dataset = props.dataset ?? host.dataset() ?? null;
    const post = untrack(() => props.post);
    if (post && dataset) loaded = await postLoaded(dataset, post).catch(() => undefined);
    // Resolve stored file-storage addresses (an image's CID) to renderable data URIs first —
    // without this, an existing post's image src is still its address when loaded into the editor.
    if (dataset) {
      try {
        blocks = await resolveExpressionAddresses(dataset, blocks);
      } catch (error) {
        console.error('BlockComposer: error resolving expression addresses', error);
      }
    }
    const doc = contentToDoc(schema, blocks);
    if (session) {
      // The session owns the document. Wait for a peer to answer; if none does, this composer is
      // first in and seeds the session from the models. A peer that answered has already carried
      // the content over, so there is nothing left to seed — and a seed that races that answer
      // converges rather than duplicating, which is what makes the wait a courtesy rather than a
      // correctness argument. See `seedSession`.
      await session.synced;
      if (v.isDestroyed) return;
      seedSession(session, doc, props.collaborate!);
      baseKeys = [];
      rebase(v);
      setVersion((n) => n + 1);
      return;
    }
    v.updateState(EditorState.create({ schema, doc, plugins: v.state.plugins }));
    baseKeys = collectKeys(blocks);
    rebase(v);
    setVersion((n) => n + 1);
  }

  onMount(() => {
    if (!mountEl) return;
    const schema = getBlockSchema();
    const state = EditorState.create({ schema, doc: contentToDoc(schema, emptyContent()), plugins: plugins(schema) });
    const v = new EditorView(mountEl, {
      state,
      nodeViews: nodeViewsFor(customNodeNames(schema), ctx),
      attributes: {
        class: props.compact
          ? `we-block-composer-editor we-block-content we-block-composer--compact${props.framed === false ? ' we-block-composer--unframed' : ''}`
          : props.handles === false
            ? 'we-block-composer-editor we-block-content we-block-composer--inline'
            : 'we-block-composer-editor we-block-content',
      },
      dispatchTransaction(tr) {
        const next = v.state.apply(tr);
        v.updateState(next);
        setVersion((n) => n + 1);
        if (tr.docChanged) checkDirty(v);
      },
      handleDOMEvents: {
        focus: () => {
          setVersion((n) => n + 1);
          return false;
        },
        blur: () => {
          setVersion((n) => n + 1);
          return false;
        },
      },
      handleClickOn(view, _pos, node, nodePos, event) {
        // The marker zone of a check-list item flips its state.
        if (node.type.name === 'list_item' && node.attrs.listType === 'check') {
          const dom = view.nodeDOM(nodePos) as HTMLElement | null;
          if (dom && event.clientX < dom.getBoundingClientRect().left + 32) return toggleChecked(view, nodePos);
        }
        return false;
      },
    });
    setView(v);

    // One listener for every block: which wrapper the pointer last went down in, so a block whose
    // input holds focus can show its toolbar without the editor's selection moving.
    const onMouseDown = (e: MouseEvent) => {
      const path = e.composedPath();
      const wrapper = path.find(
        (el) => el instanceof HTMLElement && el.classList.contains('we-block') && v.dom.contains(el),
      ) as HTMLElement | undefined;
      setActiveDom(wrapper ?? null);
    };
    document.addEventListener('mousedown', onMouseDown, true);

    props.onReady?.({
      save,
      submit,
      focus: () => {
        if (!v.isDestroyed) v.focus();
      },
      /*
        A block added from outside the editor — a button beside it — goes at the end and is selected,
        so its own input (a picture's upload, a link's address) is what the author meets next. A
        type the registry does not know adds nothing and says so.
      */
      insert: (type: string, blockProps: Record<string, unknown> = {}) => {
        if (v.isDestroyed) return;
        const nodeType = v.state.schema.nodes[customNodeName(type)];
        if (!nodeType?.isAtom) {
          console.warn(`BlockComposer.insert: no block type "${type}"`);
          return;
        }
        const at = v.state.doc.content.size;
        const tr = v.state.tr.insert(at, nodeType.create({ id: null, props: blockProps }));
        tr.setSelection(NodeSelection.create(tr.doc, at));
        v.dispatch(tr.scrollIntoView());
        v.focus();
      },
    });

    /*
      Focus after the next frame so the modal/DOM is fully settled.

      Skipped entirely where the caller says this composer is part of a page rather than something
      somebody opened — see `autoFocus`. The frame's delay is what made the old behaviour read
      badly inline: the cursor arrived a beat after the click that selected the card, so it looked
      less like a focused input than like the app starting to type.
    */
    if (props.autoFocus !== false) {
      requestAnimationFrame(() => {
        if (!v.isDestroyed) v.focus();
      });
    }

    onCleanup(() => {
      document.removeEventListener('mousedown', onMouseDown, true);
      v.destroy();
      setView(null);
      session?.destroy();
    });
  });

  // Focus when asked: `focusToken` changing to a truthy value. Not on mount, and not when put down to 0.
  createEffect(
    on(
      () => [view(), props.focusToken] as const,
      ([v, token], prev) => {
        if (!v || !token || prev?.[1] === token) return;
        // After the click that asked has finished moving focus about.
        requestAnimationFrame(() => {
          if (!v.isDestroyed) v.focus();
        });
      },
    ),
  );

  // Load whenever the content changes — including when the same instance is reused for another
  // post, which `reconcile({ key: 'id' })` in a list deliberately does.
  createEffect(
    on(
      () => [view(), props.editorState] as const,
      ([v, input]) => {
        if (!v) return;
        // A fresh composer starts empty already — unless it is joining a session, which must be
        // seeded with that empty paragraph if nobody else has content for it.
        if (input === undefined && baseline === null && !session) return;
        void load(v, input);
      },
    ),
  );

  return (
    <Column class="we-block-composer-wrapper" width={props.width ?? '100%'} ax={props.ax} ay={props.ay}>
      <div ref={mountEl} class="we-block-composer-mount" />
      <MentionCard root={() => mountEl} />
      <Show when={view()}>
        {/*
          The gutter is opt-out, not conditional on anything the composer can work out for itself:
          whether a 50px strip beside each block is worth its room is a question about the surface,
          and only the caller knows how wide that is. See `handles` on the props.
        */}
        <Show when={props.handles !== false && !props.compact}>
          <BlockHandles ctx={ctx} />
        </Show>
        <MentionMenu ctx={ctx} />
        <Show when={!props.compact}>
          <FormattingToolbar ctx={ctx} linkPrompt={linkPrompt} setLinkPrompt={setLinkPrompt} />
        </Show>
        <Show when={!props.onReady && !props.compact}>
          <div class="we-block-composer-save">
            <we-button onClick={save}>
              <we-icon name="floppy-disk" />
            </we-button>
          </div>
        </Show>
        <Show when={menu()}>
          {(m) => (
            <Portal>
              <BlockMenu
                nodeType={m().nodeType}
                position={m().anchor}
                selectType={(type) => {
                  const v = view();
                  if (v) transformBlock(v, m().pos, type);
                }}
                close={() => {
                  setMenu(null);
                  view()?.focus();
                }}
              />
            </Portal>
          )}
        </Show>
      </Show>
    </Column>
  );
}
