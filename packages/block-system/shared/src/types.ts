import type { DesignSystemProps } from '@we/design-types';

import type { ContentBlock, ContentDocument } from './content';
import type { StandoffMark } from './marks';

/** The dataset a composer/renderer works against — whichever handle the connected backend takes. */
export type BlockDataset = unknown;

/**
 * What a composer or renderer accepts as content: the blocks, a document around them, or the
 * `data:…;base64,…` string a resolved file field reads as. `decodeEditorState` turns any of them
 * into blocks.
 */
export type EditorStateInput = ContentBlock[] | ContentDocument | string;

/** A person the composer can @mention. */
export interface MentionCandidate {
  did: string;
  name: string;
  avatar?: string;
}

export type BlockComposerProps = Omit<DesignSystemProps, 'direction'> & {
  editorState?: EditorStateInput;
  dataset?: BlockDataset | null;
  /**
   * Receives the composed document on save: the blocks, and for an edit the keys of the blocks
   * that were loaded, so the save can tell the author's removals from other people's additions.
   */
  onSave?: (document: ContentDocument) => void;
  /**
   * What the save writes, for a composer that writes a post itself: a new post `kind` (`'post'`, a
   * `'reply'`, a `'message'`) in `container` or answering `respondsTo`, or, with `post`, an edit of
   * that post. The composer plans the post's block ids, reads what a reply threads under, and runs
   * `core.createPost` or `core.updatePost` through the host itself — which is why none of this is
   * an argument a template hands to an action. Given any of these, `onSave` is not called.
   */
  kind?: string;
  /** The collection a new post goes in — a channel, the space's own collection. */
  container?: string;
  /** The record a new post answers, making it a reply threaded under that record's subject. */
  respondsTo?: string;
  /** The post an edit saves over. */
  post?: string;
  /** Fires once the save has landed, with the post's id. */
  onSaved?: (post: string) => void;
  /** Fires when the save did not land, with what the person was told. What they wrote is still here. */
  onSaveFailed?: (message: string) => void;
  /**
   * Hands out the composer's own actions once it is ready. `save` serialises the document for
   * `onSave`; `submit` sends a `compact` composer's line through `onSubmit`, exactly as Enter does —
   * for a send button beside the line. An empty line sends nothing. `focus` puts the caret in the
   * composer — for something elsewhere on the page that invites somebody to write. `insert` adds a
   * block of a registered type (`'image'`, `'link'`, `'embed'`…) at the end, with the props given,
   * and selects it — for buttons beside the composer that add a picture or a link to what is written.
   */
  onReady?: (api: {
    save: () => void;
    submit: () => void;
    focus: () => void;
    insert: (type: string, props?: Record<string, unknown>) => void;
  }) => void;
  /**
   * Fires when the composer starts or stops holding work the author would mind losing.
   *
   * The one thing a modal around a composer cannot work out for itself: the content lives inside
   * the editor, so no `$local` sees it and no schema expression can ask whether anything was typed.
   * Without this, a "discard your draft?" guard could only ask *every* time, including when
   * somebody opened the composer and immediately changed their mind — which is the surest way to
   * teach people to click through the dialog that matters.
   */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Who can be @mentioned. Usually supplied by the host through context; a prop wins when given,
   * for a composer that mentions people outside the space it is rendered in.
   */
  mentions?: MentionCandidate[];
  /**
   * The id of a collection to co-edit live. The composer joins that composition's session through
   * the host (`BlockHostProvider.collab`); edits flow between everyone who has it open, and the
   * save still materialises the document to the models. Ignored where the host has no session
   * transport — a personal space has nobody to share with.
   */
  collaborate?: string;
  /**
   * Whether the composer takes focus when it mounts. On by default.
   *
   * On is right for a composer somebody OPENED: a modal is on screen because it was asked for, and
   * making the reader click again to start typing is a step that answers nothing.
   *
   * Off is right for a composer that is simply PART of a page. An inline reply box at the foot of a
   * thread mounts when the thread does — so selecting a card on a canvas put a blinking cursor in
   * the inspector's reply box while the conversation above it was still loading, which reads as the
   * app having decided you wanted to write something.
   *
   * Nothing else changes: clicking the editor focuses it, as clicking any editor does.
   */
  autoFocus?: boolean;
  /**
   * Asks a mounted composer to take focus: each time this changes to a truthy value, the caret goes
   * into the box. For a page that invites somebody to write after the composer is already on screen —
   * pressing Reply on a line — where `autoFocus` (mount only) cannot help. Falsy values do nothing,
   * so a caller can hold it at `0` until asked.
   */
  focusToken?: unknown;
  /**
   * The gutter beside each block — its settings button and its dragger. On by default.
   *
   * Turn it off where the composer is a LINE rather than a document: a reply at the foot of a
   * thread, a caption, anything narrow enough that a 50px strip of chrome beside two words is most
   * of what you can see. Almost nothing is lost by it — block types are still reachable by typing
   * `/`, and reordering matters to a page with sections in a way it does not to a sentence
   * answering somebody — while what is gained is that the composer looks like an input.
   *
   * It hides the chrome, not the capability: the document is the same shape, so a reply written
   * here is a composition like any other and opens in a full composer with its handles intact.
   */
  handles?: boolean;
  /**
   * A line rather than a document — a transcript's input, the Feed's.
   *
   * One paragraph of text with its marks, growing as somebody writes: Enter sends, Shift+Enter breaks
   * the line inside it, and nothing turns it into anything else — no `/` menu, no list or heading
   * shorthand, no toolbar, no gutter. The `@` typeahead, links and formatting shortcuts work exactly
   * as they do in a post, which is the reason this is a mode of the composer rather than a second
   * input with its own idea of a mention.
   *
   * What it sends is `onSubmit`'s `{ text, marks }` — one block's worth, its marks as a list —
   * after which it empties itself.
   */
  compact?: boolean;
  /**
   * Whether a `compact` line draws a field of its own — its fill, edge and corners. On by default.
   *
   * Off where whatever holds the line is already the field: a card that is the whole composer, with
   * the person's face beside the line and its tools under it. Then the line is words and a caret on
   * that card, inset by nothing, and the card answers the pointer and focus instead.
   */
  framed?: boolean;
  /** Sent on Enter in `compact` mode: the line's text and its marks. Nothing is sent for an empty line. */
  onSubmit?: (line: { text: string; marks: StandoffMark[] }) => void;
  /**
   * What an empty composer says: a compact one's line, or a full one's single paragraph while nothing
   * is written (its other empty paragraphs keep their usual hint).
   */
  placeholder?: string;
};

/**
 * Where the blocks a renderer draws came from, so each can be picked up on its own.
 *
 * Only what a template already has on the row: the post's id, who wrote it, and — for a composition
 * that is not in the space on screen — its dataset's key. A block is carried as its own record with
 * the post it sits in beside it, because a paragraph on its own is not somewhere to go back to.
 */
export interface BlockDragSource {
  /** The id of the collection the blocks belong to — the post. */
  within: string;
  /** The post's author, as a DID, so a receiver can tell whose words these are. */
  author?: string;
  /** The dataset key, only when the composition is not in the space on screen (a note). */
  datasetKey?: string;
  /** Where it was, by name, for a receiver that cannot look the dataset up. */
  source?: string;
}

export type BlockRendererProps = Omit<DesignSystemProps, 'direction'> & {
  editorState?: EditorStateInput;
  dataset?: BlockDataset | null;
  /**
   * Let every block be picked up on its own — a picture out of a post, a paragraph by the grip that
   * appears beside it. Absent, only whatever wraps the renderer can be dragged. The words stay
   * selectable either way: the renderer marks itself as a text region (see `we-draggable`).
   */
  blockDrag?: BlockDragSource;
};
