/**
 * How WE draws a `RecordForm`: the kit's template-held form (`heldRecordForm`), drawn in a pass of its
 * own over the bag of the template the node sits in.
 *
 * The same form a template can hold itself, so the component and the advanced path write the same
 * rows and call the operation with the same arguments by construction: both are the `records`
 * catalog over `recordTypes.declared`. The draft is the pass's local state, so no store holds it, and it
 * goes when the node does.
 *
 * Drawn with the enclosing template's bag rather than a host one, so the save runs under that
 * template's grants: a template whose bag cannot make a record gets a form that says so instead of
 * one that fails on Create. The two callbacks reach the component through a namespace added over the
 * bag for this pass only, `recordFormHost`, which nothing else can name.
 */
import { componentRegistry } from '@solid/registries/componentRegistry';
import type { RecordFormProps } from '@we/components/solid';
import type { LocalStateField, SchemaNode } from '@we/schema-shared';
import { RenderSchema, useEnclosingBag } from '@we/schema-solid';
import { heldRecordForm, recordFormLocals } from '@we/template-kit';
import { createMemo, type JSX, Show, untrack } from 'solid-js';

/** The entity a connection between two records is. */
const RELATIONSHIP = 'Relationship';

type Bag = {
  ops?: { core?: { createRecord?: unknown; connectRecords?: unknown; editRecord?: unknown } };
  /** A contract member reaches a bag as its store's accessor; a test's bag may hold the list itself. */
  recordTypes?: { creatable?: Kind[] | (() => Kind[] | undefined); declared?: Declared[] | (() => Declared[]) };
};

/** A kind as the space declares it: what its links point at. */
type Declared = { name: string; relations?: Record<string, { target?: string }> };

/** One kind the space makes, and how. */
type Kind = { value: string; via: string };

/** The kinds the space makes, read through the accessor the bag holds. */
const kindsIn = (held: Bag): Kind[] => {
  const creatable = held.recordTypes?.creatable;
  const kinds = typeof creatable === 'function' ? creatable() : creatable;
  return Array.isArray(kinds) ? kinds : [];
};

/** Every link of a kind that points at something, to read a record being changed with what it names. */
function linksOf(held: Bag | null, entity: unknown): Record<string, true> {
  const declared = held?.recordTypes?.declared;
  const kinds = typeof declared === 'function' ? declared() : declared;
  const relations = (Array.isArray(kinds) ? kinds : []).find((kind) => kind.name === entity)?.relations ?? {};
  return Object.fromEntries(Object.keys(relations).flatMap((name) => (relations[name].target ? [[name, true]] : [])));
}

/** A pass's bag: whatever the template renders against, which is always an object. */
const isBag = (value: unknown): value is Bag => !!value && typeof value === 'object';

/**
 * What the form is making, as it opens: the props, with a kind chosen where none was named — a
 * connection's own (`Relationship`, what `connectRecords` makes) for a `link`, otherwise the first
 * kind the space makes with a form, as it was when the form opened.
 */
function targetOf(props: RecordFormProps, firstKind: string | undefined): Record<string, unknown> | null {
  const named = props.entity || (props.link ? RELATIONSHIP : firstKind);
  if (!named) return null;
  return {
    entity: named ?? '',
    ...(props.canvas ? { canvas: props.canvas } : {}),
    ...(props.at ? { at: props.at } : {}),
    ...(props.link ? { link: props.link } : {}),
    ...(props.home ? { home: props.home } : {}),
    ...(props.record ? { record: props.record } : {}),
    // Read once, as the form opens: a list the page works out again must not empty what was typed.
    ...untrack(() => ({
      ...(props.fields ? { fields: [...props.fields] } : {}),
      ...(props.values ? { values: { ...props.values } } : {}),
      ...(props.title ? { title: props.title } : {}),
      ...(props.saveLabel ? { saveLabel: props.saveLabel } : {}),
    })),
  };
}

export function drawRecordForm(props: RecordFormProps): JSX.Element {
  const enclosing = useEnclosingBag();
  const bag = createMemo((): Bag | null => {
    const held = enclosing();
    return isBag(held) ? held : null;
  });

  /** Whether this template may make what the form is for. Read from its own bag: absent is refused. */
  const writable = () => {
    const core = bag()?.ops?.core;
    const write = props.link ? core?.connectRecords : props.record ? core?.editRecord : core?.createRecord;
    return typeof write === 'function';
  };

  /*
    The target the form opens on, decided once per kind: a form re-opened on a different `entity` is
    a different form, and anything else changing under it (the space's list of kinds arriving) must
    not throw away what was typed.
  */
  /*
    The kind a form that names none opens on: the first the space makes with a form, chosen once,
    when the space's kinds first arrive. A kind defined or archived while somebody is typing reorders
    that list, and must not move the form to another kind and empty it.
  */
  let firstKind: string | undefined;
  const opening = createMemo(() => {
    const held = bag();
    if (!held) return 'null';
    // Read only by a form that names no kind: one that does follows nothing about the space's kinds.
    if (!props.entity && !props.link) firstKind ??= kindsIn(held).find((k) => k.via === 'form')?.value;
    return JSON.stringify(targetOf(props, firstKind));
  });

  const node = (target: string): SchemaNode => {
    const making = JSON.parse(target) as Record<string, unknown> & { entity?: string; record?: string };
    if (!making.record) return form({ type: 'object', initial: making });
    // A record being changed is read first, with what it links to, and the form opens as it stands.
    return {
      type: 'Column',
      props: { width: '100%' },
      $localState: { changing: { type: 'object', initial: making } },
      $queries: {
        stands: {
          entity: String(making.entity),
          where: { id: String(making.record) },
          include: untrack(() => linksOf(bag(), making.entity)),
          subscribe: false,
        },
      },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'count(local.stands)' },
            then: form({
              type: 'object',
              initial: {
                $: 'merge(local.changing, { values: merge(first(local.stands), local.changing.values ?? {}) })',
              },
            }),
          },
        },
      ],
    };
  };

  const form = (opening: LocalStateField): SchemaNode => {
    const locals = recordFormLocals();
    locals.recordForm = opening;
    return {
      type: 'Column',
      props: { width: '100%' },
      $localState: locals,
      children: [
        heldRecordForm({
          modal: untrack(() => props.modal === true),
          nested: untrack(() => props.nested !== false),
          entityPicker: untrack(() => !props.entity && !props.link),
          onCreated: [{ $invoke: 'recordFormHost.saved', args: [{ $: 'result' }] }],
          onEdited: [{ $invoke: 'recordFormHost.saved', args: [{ $: 'local.recordForm.record' }] }],
          onCancel: [{ $invoke: 'recordFormHost.cancelled' }],
        }),
      ],
    };
  };

  /** The template's bag with the form's two callbacks over it, for this pass only. */
  const formBag = createMemo(() => {
    const held = bag();
    if (!held) return null;
    return Object.create(held, {
      recordFormHost: {
        value: {
          saved: (id: unknown) => props.onSaved?.(typeof id === 'string' ? id : ''),
          cancelled: () => props.onCancel?.(),
        },
      },
    }) as object;
  });

  return (
    <Show
      when={writable()}
      fallback={
        <we-text variant="footnote" color="text-muted">
          Records can't be made here.
        </we-text>
      }
    >
      <Show when={opening() !== 'null' && opening()} keyed>
        {(target) => (
          <Show when={formBag()} keyed>
            {(stores) => <RenderSchema node={node(target)} stores={stores as never} registry={componentRegistry} />}
          </Show>
        )}
      </Show>
    </Show>
  );
}
