/**
 * Reading the canvas as a tree.
 *
 * The same cards, the same connections, the same records — arranged by what they say about each other
 * rather than by where somebody dropped them. Freeform is where a conversation's output *lands*; a
 * tree is where a group works out what follows from what, and which of several things they most agree
 * about. Both are readings of one dataset, which is why this is a mode of the canvas rather than a
 * second surface: switching must not cost the arrangement, and it does not — the placements are
 * untouched, so coming back finds every card exactly where it was left.
 *
 * Shared by the workshop and the Coasys space, as `canvas.ts` is: the tree was the workshop's first,
 * and the Coasys canvas reads the same way rather than growing a second spelling of it. What stays a
 * template's own is what its readers decide *with* — the workshop's heat map, for one, which is the
 * order lens of its key and lives beside the colours it blends between.
 *
 * ## Five controls, and why each exists
 *
 * - **The mode.** In the address (`?tree=1`), so a link carries the reading. A reader who sends
 *   somebody "look at this" means the shape they are looking at.
 * - **The spine.** A canvas's connections are a general graph: a card may be related to several others
 *   in several ways, and nothing in the data says which of those makes a *parent*. So a tree is always
 *   "follow this one kind", chosen from the kinds this community has named. Also in the address, for
 *   the same reason.
 * - **The order.** By hand, by date either way, or by a signal. Genuinely different questions — "what
 *   do we mean to do about it", "what came first" or "what is latest", "what do we most agree on" — and
 *   the first is the one the others cannot answer, which is why dragging imprints a rank rather than
 *   merely looking sorted.
 * - **The card size.** Medium for now, with no picker: three sizes earned less than the room the
 *   control took on the strip. The sizes are still defined, so a picker can come back as one control.
 * - **The sizing.** Whether a card is drawn at the step its contents earned — how much it holds
 *   snapped to a few sizes — or at one size. A preference on the device rather than view state: how
 *   a card is drawn is about the display somebody is sitting at, which is also why a link does not
 *   carry it. See `sizeByContents` and `SIZE_CARD_RULES`.
 *
 * ## Where the strip sits, and why it is not in the key
 *
 * The key panel answers "what do the colours mean". This answers "how is the canvas arranged", which
 * is a different question, and the key's own header says as much. A panel is the other obvious home and
 * is wrong for one reason that decides it: a panel can be closed, and the engine's own rule is that a
 * state the layout obeys has to be visible and reversible. A reader who closed the panel would be left
 * in a mode with nothing on screen offering the way out.
 *
 * So it is a compact strip in the canvas's own corner — which is also the objection an earlier chip
 * there earned, and the difference is worth stating: that chip *reported* something the key already
 * said, where this is the only control for a state nothing else can change.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** The box a card is given in each reading size, in world units. Post-it proportions throughout. */
const CARD_SIZES: Record<string, { width: number; height: number }> = {
  sm: { width: 120, height: 90 },
  md: { width: 180, height: 135 },
  lg: { width: 260, height: 195 },
};

/** What the freeform canvas parks an unplaced card in, and the size a tree card falls back to. */
export const CANVAS_CARD = CARD_SIZES.md;
/** A field opened out of a card — the box `FIELD_NODE_RULE` draws, so the layout gives it that room. */
const FIELD_BOX = { width: 170, height: 44 };

/**
 * The locals the canvas route declares for this.
 *
 * `treeMode`, `spine` and `order` are **view state**: send the address to somebody and they should see
 * the shape you are looking at. `signalType` travels with `order` for the same reason — "ranked by
 * agreement" is not the same picture as "ranked by importance".
 *
 * `cardSize` is a **preference**, kept on the device: it is about the screen somebody is sitting at,
 * and a link that shrank the recipient's cards would be imposing a decision that was never about them.
 */
export const TREE_LOCALS = {
  treeMode: { type: 'boolean', initial: false, syncParam: { name: 'tree', push: true } },
  spine: { type: 'string', initial: '', syncParam: 'spine' },
  order: { type: 'string', initial: 'manual', syncParam: 'order' },
  signalType: { type: 'string', initial: '', syncParam: 'by' },
  /*
    Medium, and nothing to change it with: the picker was taken off the strip for the room, since the
    sizes bought little. The sizes and the reframe on a change stay, so bringing it back is one control
    — but no longer kept on the device, which would leave anybody who had picked large stuck on it with
    no way back.
  */
  cardSize: { type: 'string', initial: 'md' },
  /*
    Cards sized by what they hold — the seed stamps each card's box from its children, so a card
    holding much is drawn larger at a few set steps and one holding nothing is a dot. A preference,
    kept on the device like the card size: how a card should be drawn is about the display somebody
    is sitting at, and a link that shrank the recipient's cards would be imposing a decision that was
    never about them.
  */
  sizeByContents: { type: 'boolean', initial: true, persist: 'canvas.view.sizeByContents' },
  /*
    How much each person's voice counts in a reaction's score — `did=50,did=0`, anyone not named in
    full. View state like the order it re-weighs: a link carries the weighting, so somebody sent it sees
    the tree ordered the way the sender was reading it.
  */
  voices: { type: 'string', initial: '', syncParam: 'voices' },
  // Who those voices are — what the canvas seed last reported. See `TREE_VOICE_SUMMARY`.
  voiceSummary: { type: 'object', initial: null },
} as const;

/**
 * The two vocabularies the strip picks from.
 *
 * Both subscribed, because a community names a kind of connection or a kind of reaction while people
 * are looking at the canvas — that is what the vocabulary settings are for — and a picker that had to
 * be reloaded to offer one would make the new word look like it had not saved.
 */
export const TREE_QUERIES = {
  relationshipKinds: { entity: 'RelationshipType', order: { name: 'asc' }, subscribe: true },
  treeSignalTypes: { entity: 'SignalType', order: { name: 'asc' }, subscribe: true },
} as const;

export const TREE_ON = 'local.treeMode';

/**
 * Whether each card is sized by what it holds — the `sizeByContents` preference.
 *
 * One spelling for the four places that read it: the seed's `sizeBy` decides whether a card carries
 * the fields at all, the layout's field reads place by them, the card's rules draw them, and the
 * strip's button sets them. Spelled out in each they would drift; answered once, turning the
 * preference off asks for nothing and every card falls back to its ordinary box — `sizeBy` is also
 * one of the seed's `refreshOptions`, so the change re-reads in the background rather than throwing
 * the graph away.
 */
export const SIZE_BY_CONTENTS = 'local.sizeByContents';

/**
 * The canvas seed's `sizeBy`, off the same preference — which relation a card's box is worked out
 * from. `children`, the containment the canvas's membership already uses, so a card's size says how
 * much it holds. The count rides in the read the seed already makes for `counts`, which is why this
 * asks for no projections of its own.
 */
export const TREE_SIZE_BY: SchemaProp = { $: `(${SIZE_BY_CONTENTS}) ? 'children' : null` };

/**
 * The spine, as the tree reads it — `graphTreeSpine`, the graph module's function that is the one
 * reader of the picker's spelling.
 *
 * `local.spine` holds what the picker and the address hold: a `RelationshipType` id as it always has,
 * `rel:Class.prop` for one model relation and `rel:*` for all of them. Nothing here decodes that string;
 * every reader asks `graphTreeSpine` for what it needs — the layout's selector, the faint lines,
 * whether the seed draws relations — and the drag is handed the typed spine itself. So an address saved with
 * `?spine=<kindId>` still means the same tree, and a new kind of spine is one function's business.
 */
const SPINE = 'graphTreeSpine({ value: local.spine })';

/** The spine, as the `forest` layout names one: one field of a line, and the value it must hold. */
const SPINE_SELECTOR = `${SPINE}.selector`;

/**
 * The models' own declared relations, followed as tree edges — the canvas seed's `relations`, only in
 * tree mode.
 *
 * An extracted item points at what it hangs under through a field of its own, without any
 * `Relationship` record being written, so in the tree the seed also emits a `relation` edge per
 * declared link — parent at the pointed-at end — and pulls in children nobody placed. The spine picker
 * offers those links (`rel:Class.prop`, `rel:*`) and `SPINE_SELECTOR` reads them, so a canvas that
 * offers the picker without this draws every card of a model-relation tree in the unconnected zone.
 *
 * Kept off on the freeform canvas, whose lines stay the ones somebody drew: a canvas read freely has
 * no "under", and drawing every claim the models hold there would be a tangle, not a map. Kept off too
 * while the spine is one connection kind: that tree is built from `Relationship` records alone, and
 * pulled-in records would only crowd its unconnected area.
 */
export const TREE_RELATIONS: SchemaProp = {
  $: `${TREE_ON} && ${SPINE}.relations ? { children: true } : false`,
};

/**
 * Which reaction the order is reading, whether or not anybody has picked one.
 *
 * The picker falls back to the community's first type so it never shows an empty box — and that was the
 * whole of the bug: the *displayed* value fell back while `local.signalType` stayed empty, so "by
 * reaction" weighed nothing, ordered by date instead, and looked exactly like a sort that did not work.
 * A control showing a choice that is not in force is worse than one showing none.
 *
 * So the fallback is named once and every reader shares it: the picker's value, the test below, and the
 * weight the seed fetches. A local cannot be seeded from a subscription — `initial` is static and the
 * types arrive later — so the fallback has to live in the expression rather than in the declaration.
 */
export const SIGNAL_IN_FORCE = `(local.signalType ? local.signalType : first(local.treeSignalTypes).id)`;

export const BY_SIGNAL = `(local.order == 'signal' && ${SIGNAL_IN_FORCE})`;

/**
 * Which card field the siblings are ordered by.
 *
 * `canvasRank` is the order somebody dragged, `weight` is what the reactions say, and `createdAt` is
 * the order things were said in — which is the state a canvas starts in rather than a mode anybody has
 * to choose, since a fresh canvas carries no ranks and nothing has been weighed.
 */
const SORT_FIELD = `(local.order == 'manual' ? 'canvasRank' : (${BY_SIGNAL} ? 'weight' : 'createdAt'))`;

/**
 * Strongest first; oldest or newest first, as asked.
 *
 * "Most agreed" belongs at the left of a row, and so does whichever end of time the reader asked for —
 * different numbers running different ways, so the direction follows the order rather than the field.
 * A dragged order is ascending because the rank *is* the position.
 */
const SORT_DIRECTION = `((${BY_SIGNAL} || local.order == 'newest') ? 'desc' : 'asc')`;

/**
 * A box as the expression grammar spells an object literal — bare keys, not JSON.
 *
 * `JSON.stringify` would emit `{"width":180}`, and a quoted key is not the grammar's spelling of one.
 * It happens to parse, which is exactly why writing it that way is a trap: the schema validates, and
 * the day the parser is tightened every card on the canvas silently loses its size.
 */
const box = (size: { width: number; height: number }) => `{ width: ${size.width}, height: ${size.height} }`;

const CARD_BOX = `(local.cardSize == 'sm' ? ${box(CARD_SIZES.sm)} : (local.cardSize == 'lg' ? ${box(CARD_SIZES.lg)} : ${box(CARD_SIZES.md)}))`;

/**
 * How each card is weighed, for the seed — whenever the tree is shown, and whenever the order is a
 * reaction, in either mode.
 *
 * Not only while ordering by a reaction, which is what it used to be, and why choosing "by reaction"
 * dimmed the whole canvas and redrew it: the weights were only asked for at the moment they were
 * needed, so the choice changed the seed and the graph reloaded. Read whenever the tree is up, they
 * are already there when the order changes, and "by reaction" is the same re-sort the other orders
 * are. Picking a different reaction still reads again — in the background, since `weigh` is one of
 * the canvas seed's `refreshOptions`, and the rows move when the new weights arrive.
 *
 * Kept on the freeform canvas while "by reaction" is the order chosen. A refresh replaces each card's
 * data wholesale, so turning the weights off there took them off the cards — and coming back to the tree
 * travelled into an order by date, then re-sorted once the weights were read again: two movements, the
 * first to an order nobody chose. Kept, they are on the cards when the tree comes back, and it travels
 * straight into the order the reader picked. The canvas pays for it only while that order is chosen;
 * otherwise it reads none, since nothing there is ordered.
 *
 * The community's own `aggregate` is passed through rather than worked out here, with the type's `mode`
 * beside it: the seed reads them by the rule every reaction surface uses (`aggregateFor`), under which a
 * stored `count` on a rating means its average — every type nobody set an aggregate for still carries
 * the manifest's default `count`. Without the mode a star rating ordered its cards by how many people
 * had rated them. `me` is the reader, so each card also says what they gave, for its reaction mark.
 *
 * Muted authors are left out, because every other reaction surface in WE leaves them out and this would
 * otherwise be the one place somebody a reader has muted still moves their cards about.
 */
export const TREE_WEIGH: SchemaProp = {
  $:
    `(${TREE_ON} || local.order == 'signal') && ${SIGNAL_IN_FORCE} ? { signalTypeId: ${SIGNAL_IN_FORCE},` +
    ` aggregate: find(local.treeSignalTypes, { id: ${SIGNAL_IN_FORCE} }).aggregate,` +
    ` mode: find(local.treeSignalTypes, { id: ${SIGNAL_IN_FORCE} }).mode,` +
    ` rangeMin: find(local.treeSignalTypes, { id: ${SIGNAL_IN_FORCE} }).rangeMin,` +
    ` rangeMax: find(local.treeSignalTypes, { id: ${SIGNAL_IN_FORCE} }).rangeMax,` +
    ` step: find(local.treeSignalTypes, { id: ${SIGNAL_IN_FORCE} }).step,` +
    ` excludeAuthors: identity.mutedDids, me: identity.ownDids } : null`,
};

/**
 * How much each person's voice counts, for the canvas seed — see `voices` in `TREE_LOCALS`. Applied to
 * answers already on the cards, so a slider dragged across it re-weighs the tree with no query.
 */
export const TREE_WEIGHTS: SchemaProp = { $: 'local.voices' };

/**
 * Who answered, from the canvas seed — held so the strip can list them beside the canvas. The graph
 * reports it only when it changes.
 */
export const TREE_VOICE_SUMMARY: SchemaProp = { $setLocal: 'voiceSummary', value: { $: 'event' } };

/** The voices as the list draws them — see the graph module's `graphVoices`. */
const VOICES =
  'graphVoices({ summary: local.voiceSummary, param: local.voices, profiles: identity.profiles, me: identity.ownDids })';

/** One of them, by the DID a row of the list is keyed on. */
const VOICE = `(find(${VOICES}, { did: voiceDid }))`;

/**
 * Whose voice counts, and how much — a list of everybody who answered with the reaction the tree is
 * ordered by, each with a slider.
 *
 * Every voice starts in full, and weights only matter against each other, so each row also says the
 * person's share of the whole say, which is the number that reads. "Only" is the quickest way to one
 * person's view — everybody else to nothing — and "Equal" puts everything back and leaves the address
 * clean. A voice at nothing is left out, exactly as a muted one is; a card only they answered has no
 * score.
 *
 * Only while ordering by a reaction: under any other order there is nothing a voice changes.
 */
const voicesControl: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "local.order == 'signal'" },
    then: {
      type: 'we-popover',
      props: { placement: 'bottom-start' },
      children: [
        {
          type: 'we-button',
          slot: 'trigger',
          props: {
            // Marked while anybody's voice is not in full, so a weighted order is never mistaken for a plain one.
            variant: { $: "local.voices ? 'soft' : 'ghost'" },
          },
          children: [
            { type: 'we-icon', props: { name: 'users-three' } },
            { $: "local.voices ? 'Voices · weighted' : 'Voices'" },
          ],
        },
        {
          type: 'div',
          slot: 'content',
          children: [
            {
              type: 'Column',
              props: { bg: 'surface-raised', r: 'surface', p: '400', gap: '300', width: '340px', shadow: 'lg' },
              children: [
                {
                  type: 'Row',
                  props: { ay: 'center', gap: '200', width: '100%' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'label', flex: '1' },
                      children: ['Whose voice counts'],
                    },
                    {
                      type: 'we-button',
                      props: {
                        size: 'xs',
                        variant: 'ghost',
                        disabled: { $: '!local.voices' },
                        onClick: { $setLocal: 'voices', value: '' },
                      },
                      children: ['Equal'],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: `count(${VOICES})` },
                    else: {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-muted' },
                      children: ['Nobody has answered with this signal on this canvas yet.'],
                    },
                    then: {
                      type: 'Column',
                      /*
                        Room under the last row. A slider's thumb stands proud of its track, so the
                        list's content ran a few pixels past its last box — and a scroller one pixel
                        over shows a bar, which is why the list always had one however few people it held.
                      */
                      props: { gap: '300', width: '100%', maxHeight: '60vh', overflowY: 'auto', pb: '200' },
                      children: [
                        {
                          type: '$each',
                          /*
                            Over the DIDs, not the rows. \`$each\` keys a row by the item itself, and the rows are
                            rebuilt on every movement of a slider — so iterating them remounted the row, and the
                            slider under the pointer, mid-drag. A string keys by its value, so a person's row
                            stays mounted and reads its numbers by DID.
                          */
                          props: { items: { $: `${VOICES}.map(v, v.did)` }, as: 'voiceDid' },
                          children: [
                            {
                              type: 'Column',
                              props: { gap: '100', width: '100%' },
                              children: [
                                {
                                  type: 'Row',
                                  props: { ay: 'center', gap: '200', width: '100%' },
                                  children: [
                                    {
                                      type: 'we-avatar',
                                      props: {
                                        size: 'xs',
                                        image: { $: `(find(${VOICES}, { did: voiceDid })).avatar` },
                                        hash: { $: 'voiceDid' },
                                        initials: { $: `(find(${VOICES}, { did: voiceDid })).name` },
                                        icon: { $: `(find(${VOICES}, { did: voiceDid })).pretend ? 'robot' : ''` },
                                      },
                                    },
                                    {
                                      type: 'Column',
                                      props: { flex: '1', minWidth: '0' },
                                      children: [
                                        {
                                          type: 'we-text',
                                          props: { truncate: true },
                                          children: [{ $: `${VOICE}.mine ? ${VOICE}.name + ' (you)' : ${VOICE}.name` }],
                                        },
                                        {
                                          type: 'we-text',
                                          props: { variant: 'footnote', color: 'text-muted' },
                                          children: [
                                            {
                                              $: `${VOICE}.cards + ' ' + plural(${VOICE}.cards, 'card', 'cards') + ' · average ' + ${VOICE}.mean`,
                                            },
                                          ],
                                        },
                                      ],
                                    },
                                    {
                                      type: 'we-text',
                                      props: { variant: 'label', color: 'text-muted' },
                                      children: [{ $: `${VOICE}.share + '%'` }],
                                    },
                                    {
                                      type: 'we-button',
                                      props: {
                                        size: 'xs',
                                        variant: 'ghost',
                                        onClick: {
                                          $setLocal: 'voices',
                                          value: {
                                            $: `graphVoicesParam({ param: local.voices, only: voiceDid, voices: ${VOICES} })`,
                                          },
                                        },
                                      },
                                      children: ['Only'],
                                    },
                                  ],
                                },
                                {
                                  type: 'we-slider',
                                  props: {
                                    size: 'sm',
                                    width: '100%',
                                    min: 0,
                                    max: 100,
                                    step: 5,
                                    value: { $: `${VOICE}.weight` },
                                    // As it moves: the tree re-weighs from what is already read, so there is nothing to wait for.
                                    onInput: {
                                      $setLocal: 'voices',
                                      value: {
                                        $: 'graphVoicesParam({ param: local.voices, did: voiceDid, weight: event.detail })',
                                      },
                                    },
                                  },
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/**
 * The layout, either way.
 *
 * One expression rather than two graphs. The engine rearranges what is already loaded on a layout
 * change and travels the cards to their new places, so the switch is one movement over one set of
 * cards — where two `GraphView`s would unmount one and mount the other, throwing away the selection,
 * the camera and every card's identity in the process.
 *
 * `card` is the box the freeform canvas parks an unplaced card in — the caller's own card size, so a
 * suggestion lands in a slot it fits. Everything else is the same reading: the tree, the fields an
 * opened card is given (`kindSizes`), and the placement fields a card's own size is stored in.
 *
 * While `sizeByContents` holds, both layouts also read the box the seed stamped (`sizeWidth`,
 * `sizeHeight`). The forest's rank pitch and measure come from them directly; the freeform side asks
 * for the fields in order — a size somebody *chose* still wins, with the stamped step beside it for
 * a card nobody sized. A dot on the freeform canvas keeps its placement: it is the mark that
 * shrinks, not the place it was put.
 *
 * Unplaced cards go in a box either way: the tree's "Unconnected" zone, and on the freeform canvas a
 * "Not placed yet" box beside the placed cards. The canvas used to park them in a row across the top
 * of whatever was on screen, which moved with the camera and was never written down, so the same
 * cards were somewhere different after every reload or pan.
 */
export function treeLayout(opts: { card?: { width: number; height: number } } = {}): SchemaProp {
  const card = opts.card ?? CANVAS_CARD;
  return {
    $:
      `${TREE_ON} ? { type: 'forest', options: { spine: ${SPINE_SELECTOR}, sortBy: ${SORT_FIELD},` +
      ` sortDirection: ${SORT_DIRECTION}, card: ${CARD_BOX}, unattachedLabel: 'Unconnected',` +
      ` widthField: (${SIZE_BY_CONTENTS}) ? 'sizeWidth' : null,` +
      ` heightField: (${SIZE_BY_CONTENTS}) ? 'sizeHeight' : null } }` +
      ` : { type: 'manual', options: { size: ${box(card)}, kindSizes: { property: ${box(FIELD_BOX)} },` +
      ` widthField: (${SIZE_BY_CONTENTS}) ? ['canvasWidth', 'sizeWidth'] : 'canvasWidth',` +
      ` heightField: (${SIZE_BY_CONTENTS}) ? ['canvasHeight', 'sizeHeight'] : 'canvasHeight',` +
      ` unplacedLabel: 'Not placed yet' } }`,
  };
}

/**
 * When the tree is brought back into view: whenever its cards change size.
 *
 * Re-ordering a row keeps the camera where it is — a vote landing must not lurch the view — but bigger
 * cards make a bigger tree, and switching to large ones left cards off the screen. The graph centres
 * it again and zooms out only if it no longer fits, never in, so the size somebody picked is the size
 * they see. Only in the tree: on the freeform canvas every card has its own size and the tree's is
 * not what sets it.
 *
 * The sizing preference is in the key for the same reason: sizing the cards by what they hold is a
 * change of size, and the frame that fit one tree does not necessarily fit the other.
 */
export const TREE_REFRAME: SchemaProp = {
  $: `${TREE_ON} ? local.cardSize + (${SIZE_BY_CONTENTS} ? '+sized' : '') : ''`,
};

/**
 * The gestures, either way.
 *
 * `arrange-nodes` replaces `drag-node` rather than joining it: both claim a press on a card, so listing
 * the two would have whichever came first win, and the winner would be the wrong one in one of the two
 * modes. `select` stays ahead of both, exactly as it does on the freeform canvas — it does not claim
 * the press, and it needs to see it to know what a release means.
 *
 * `marquee-select` is dropped in tree mode. A rectangle over an arrangement nobody chose selects
 * whatever the layout happened to put in it, which is a set with no meaning; and the thing a reader
 * wants a selection *for* on a canvas is moving cards together, which a tree does not do.
 *
 * A drag reorders siblings only while they are shown **as arranged**. Ordered by date or by reaction, a
 * card dragged along its row would slide into a place the order then takes back — so there it can still
 * move under another parent, and lands wherever that order puts it.
 *
 * `keep` mirrors the one refusal `arrangeOnTree` makes that the gesture cannot work out for itself: a card
 * whose connection to its parent has been commented on or reacted to is not taken out of its tree by a drag,
 * because that would delete the connection and everything said about it. The counts are on each line
 * already — the seed reads them for the cards — so the preview says so before the card is let go.
 */
export const TREE_BEHAVIOURS: SchemaProp = {
  $:
    /*
      A right-drag from a card draws a connection from it, in both readings — the quick form beside the
      handles on a selected card, which stay. First, because a press belongs to the first gesture that
      claims it and nothing else here tells the buttons apart.
    */
    `${TREE_ON} ? [{ type: 'connect-nodes', options: { button: 'secondary' } }, 'node-double-click', 'canvas-double-click', 'select',` +
    ` { type: 'arrange-nodes', options: { reorder: local.order == 'manual',` +
    ` keep: ['responsesCount', 'signalsCount'],` +
    ` keepReason: 'People have discussed this connection. Select the line itself to remove it.' } }, 'pan-zoom']` +
    ` : [{ type: 'connect-nodes', options: { button: 'secondary' } }, 'node-double-click', 'canvas-double-click', 'marquee-select', 'select',` +
    ` { type: 'drag-node', options: { pin: true } }, 'pan-zoom']`,
};

/**
 * The same gesture in the tree, where what a drag means is different — the `onNodeArrange` prop.
 *
 * On the canvas a drag writes a coordinate, because the position IS the data. In the tree the
 * layout derives the position, so a drag writes the structure the layout reads: a card dropped on
 * another becomes its child, dropped beside one it is reordered there, dropped in the unconnected
 * zone it comes out of its tree. The behaviour reports which of the three, and the store decides
 * what each means — including the refusals, since only something that knows which connection is
 * the spine can tell that a drop would put a card inside itself.
 *
 * The spine goes with it, and has to: what makes a parent a parent is this community's own
 * vocabulary and this reader's current choice, neither of which a store can know.
 */
export function treeArrange(canvas: SchemaProp): SchemaProp {
  return { $invoke: 'weApp.content.arrangeOnTree', args: [canvas, { $: SPINE }, { $: 'event' }] };
}

/**
 * `SIZE_CARD_RULES` parameterised on the tree-mode expression — see the rule below for what the two
 * `when` branches mean. A view that is always freeform passes `'false'`: the mode the rule reads is
 * the *host's*, and a second graph on the same data shares the host's locals without sharing the
 * layout they pick.
 */
export function sizeCardRules(treeOn: string): SchemaProp {
  return {
    $:
      `(${SIZE_BY_CONTENTS}) ? [` +
      `{ when: (${treeOn}) ? { 'data.sizeForm': 'dot' } :` +
      ` { 'data.sizeForm': 'dot', 'data.canvasWidth': { exists: false } },` +
      ` style: { shape: 'circle', size: 12, labelMinZoom: 1000 } },` +
      `{ style: { width: { from: 'data.sizeWidth' }, height: { from: 'data.sizeHeight' },` +
      ` contentScale: { from: 'data.sizeScale' } } }] : []`,
  };
}

/**
 * The drawing "size by contents" asks for on top of a card's own data — see `SIZE_BY_CONTENTS`.
 *
 * Two rules, in one entry for a `nodeStyle` list, after the cluster rule and before the placed one so
 * a size somebody *chose* still wins on the freeform canvas:
 *
 * - **A card holding nothing is a different mark, not a smaller card.** The seed stamps `sizeForm:
 *   'dot'` on it, and it draws as a 24px circle whose caption waits for a pointer — `labelMinZoom`
 *   set past any reachable zoom keeps it off until a hover or selection asks — since a 24px *card* is
 *   a card nobody can read that still takes a card's room. On the freeform canvas the mark is only
 *   for a card nobody sized: a card given a width keeps its box, its shape and its resize handles —
 *   a size a person chose is the narrower fact and wins, as it does over the stamped step below. The
 *   tree dots it anyway, where a size picked for a wall claims a significance the rank does not
 *   support — see `TREE_CARD_STYLE`.
 * - **A card holding something is drawn at the step its count earned**, the content grown by the
 *   same step (`sizeScale`), so a 2x card reads as a 2x card rather than a big box of small text.
 *
 * The seed stamps the fields only while the preference says so — `data.sizeForm`, `sizeWidth`,
 * `sizeHeight`, `sizeScale`, absent entirely otherwise — and a `{ from: ... }` reference a card
 * cannot answer contributes nothing, so the same rules serve a canvas whose seed knows no `sizeBy`.
 * A cluster carries no stamp either: what a call's node holds is a different claim from the record's
 * own children, and the seed leaves the field off rather than let one be drawn as a leaf.
 */
export const SIZE_CARD_RULES: SchemaProp = sizeCardRules(TREE_ON);

/**
 * `SIZE_CARD_RULES` for a graph that is always freeform — a second view on the same data, like the
 * call overlay on a canvas. Its dot condition is the freeform one unconditionally: a size somebody
 * chose wins there exactly as it does on the canvas, whatever mode the canvas beside it is in.
 */
export const MANUAL_SIZE_CARD_RULES: SchemaProp = sizeCardRules('false');

/**
 * A card's box: uniform in a tree, its own on the canvas.
 *
 * Uniform deliberately, and it is the decision that makes a tree readable. A rank reads as
 * significance, so cards at the sizes somebody chose while arranging a wall would claim an importance
 * the data does not support — the widest card on a row would look like the answer whatever its weight.
 * What survives is colour, which in this space is meaning, and the counts, which are what say *why* an
 * order is the order it is.
 *
 * While `sizeByContents` holds the uniform box is the stamped step instead — how much a card holds IS
 * the significance a rank reads as, and the count is its honest measure. The dot rule above still
 * stands beside it: a leaf in a tree is a mark on its parent's line, not a shrunken card.
 *
 * Expressed as a value that is either a number or a field reference, which is what lets one rule serve
 * both modes: a reference the card cannot answer contributes nothing and falls through to the rule
 * above, so a card with no size of its own is unaffected either way.
 */
export const TREE_CARD_STYLE = {
  width: {
    $: `${TREE_ON} ? ((${SIZE_BY_CONTENTS}) ? { from: 'data.sizeWidth' } : (${CARD_BOX}).width) : { from: 'data.canvasWidth' }`,
  },
  height: {
    $: `${TREE_ON} ? ((${SIZE_BY_CONTENTS}) ? { from: 'data.sizeHeight' } : (${CARD_BOX}).height) : { from: 'data.canvasHeight' }`,
  },
  cardShape: { $: `${TREE_ON} ? 'note' : { from: 'data.canvasCardShape' }` },
  contentScale: {
    $: `${TREE_ON} ? ((${SIZE_BY_CONTENTS}) ? { from: 'data.sizeScale' } : 1) : { from: 'data.canvasContentScale' }`,
  },
  // Stacking is meaningless where nothing overlaps, and a card sent behind on the canvas must not be
  // behind anything here — there is nothing for it to be behind.
  z: { $: `${TREE_ON} ? 0 : { from: 'data.canvasZ' }` },
  /*
    Each card's score for the reaction the tree is ordered by, on its lower edge, pressed to give one's
    own — see `ReactionBadge`. Only while that is the order: under any other the number would be a
    ranking nobody asked to see, and the inspector already holds every reaction for the card selected.
  */
  badge: { $: `${TREE_ON} && ${BY_SIGNAL} ? 'reaction' : ''` },
};

/**
 * A node carrying no `sizeBy` stamp still gets the uniform box — for the end of a `nodeStyle` list,
 * after `TREE_CARD_STYLE`.
 *
 * `TREE_CARD_STYLE`'s stamped references defer when the node cannot answer them, and what they defer
 * *to* is the card's own canvas size — the very claim the tree sets aside. A call's node is stamped
 * with nothing on purpose (what it holds is a different claim from the record's own children — see
 * `SIZE_CARD_RULES`), so a call record somebody once resized on the freeform canvas would rank at
 * that chosen size, while every other card stands uniform. The same deferral serves it here: this
 * rule's plain numbers override the deferred `canvasWidth`, and the stamp's own fields still win for
 * every node that carries them, since this rule only matches where they do not.
 *
 * Emitted only while the tree is drawn *and* the preference that stamps exists — off the preference
 * the tree style answers numbers already, and off the tree the field a node holds out is the size it
 * was given, which is the point of the canvas.
 */
export const TREE_UNSTAMPED_RULE: SchemaProp = {
  $:
    `${TREE_ON} && ${SIZE_BY_CONTENTS} ? [` +
    `{ when: { 'data.sizeForm': { exists: false } },` +
    ` style: { width: (${CARD_BOX}).width, height: (${CARD_BOX}).height, contentScale: 1 } }] : []`,
};

/*
  Every child hangs off the bottom of its parent and is met at its own top.

  Left to the geometry, a parent's three children get three different-looking relationships: the
  outer two spread sideways far enough that their left and right edges are the shortest path, and
  only the middle one is met at its top. They are the same relationship, and in a tree the
  arrangement is what carries that — so the rank has to read as one thing.

  `ignoreRoute` is the other half of the same sentence, and without it the rank still did not read as
  one thing: a line somebody had pulled to a card's left side on the canvas, or bent around something
  that is no longer in the way, kept doing both here. Those are decisions about one connection on one
  canvas, which is the narrower fact and wins everywhere the canvas is what is being read — and this is
  not that. Nothing is unwritten; going back to the canvas finds every one of them again, and the bend
  going away and coming back is animated rather than snapped.
*/
const ANCHORED = `{ style: { sourceAnchor: 's', targetAnchor: 'n', ignoreRoute: true } }`;

/**
 * The connections a tree is NOT following, drawn faint.
 *
 * Kept rather than hidden, and this is the honest half of placing each card under one parent. A card
 * related to two others by the spine sits under one of them; the other claim is still true and is
 * still drawn, so nothing is lost — and a connection of another kind entirely ("contradicts", while
 * the spine is "supports") is exactly the thing a reader following a decision pathway wants to notice.
 *
 * Faint rather than absent because a tree with every other line at full strength is a tangle, and the
 * lines that make the shape have to be the ones the eye follows first.
 *
 * ## The spine keeps the canvas's own curve
 *
 * It was drawn with right angles here, on the reasoning that a reader follows a rank down an elbow
 * rather than across a curve. That is true of an org chart and wrong of this: the shape is the same
 * shape either way, and switching the line style as well as the arrangement makes the mode read as a
 * different *drawing* rather than as the same cards seen another way — which is the one thing a mode of
 * the canvas should not do. A line style is worth offering later, on its own, for both modes.
 */
export const TREE_EDGE_RULES: SchemaProp = {
  /*
    The lines that are not the spine are drawn faint, by the field the picked spine reads —
    `graphTreeSpine` answers which: `data.relation` for a model relation, `data.relationshipTypeId` for a connection
    kind, and the edge's `type` for all model relations at once. A line that carries neither is dimmed
    either way, which is the point: what is not the spine is background. Under "Any connection" every
    line is the spine, so nothing is.
  */
  $:
    `${TREE_ON} ? (${SPINE}.offSpine ? [${ANCHORED}, { when: ${SPINE}.offSpine,` +
    ` style: { opacity: 0.25, dashed: true, arrow: 'none' } }] : [${ANCHORED}]) : []`,
};

/**
 * The strip: the mode, and — once in it — what the shape is made of.
 *
 * The pickers are only drawn in tree mode because none of them means anything outside it, and a control
 * that is present and inert is worse than one that is absent: it invites a press and answers with
 * nothing. The mode button is always there, which is the other half of the same rule.
 *
 * `sized` opts a caller in to the sizing toggle: it sets the preference the canvas's `sizeBy`,
 * layout and rules all read, so a canvas that asked for none of them has no business showing a
 * button that would visibly do nothing.
 */
export function treeStrip(opts: { below?: string; controls?: SchemaNode[]; sized?: boolean } = {}): SchemaNode {
  /*
    Where the strip's top edge goes.

    `below` is the line the surrounding chrome ends at, which the caller knows and this does not: on the
    workshop it is the pinned pill bar, whose height is an expression over the control-height token and
    a theme's offset to it. Without it the strip sat at the container's own top corner — *underneath* the
    call pill and the undo/redo pills, which are `position: fixed` over the whole route. The controls
    rendered perfectly, measured correctly and could not be seen or pressed.

    Absent means the corner, which is right for a canvas with nothing pinned over it.
  */
  const top = opts.below ? `calc(${opts.below} + var(--we-space-300))` : 'var(--we-space-300)';
  return {
    type: 'Row',
    props: {
      /*
        Pinned to the corner with `top`/`left` rather than nudged with `x`/`y`.

        The design system prefers the transform pair for anything in flow, because those respond to a
        breakpoint and compose with rotation. This is not in flow: it is an overlay whose whole
        instruction is "that corner, that far in", and `top` is the property that says so. A transform
        would say "this far from wherever you would otherwise have been", which for an absolutely
        positioned child of a flex container is the content-box origin — the same place, arrived at less
        directly and unclamped by the box.
      */
      position: 'absolute',
      top,
      /*
        A plain token, where the pills beside it need `--we-chrome-left`.

        They are `position: fixed`, so they resolve against the viewport and have to add back the
        sidebar and any left-hand dock themselves. This is `absolute` inside the route, which the shell
        has already inset by both — so the same visual gap is the bare token, and reading the chrome
        variable here would push the strip in by the sidebar's width twice.
      */
      left: '300',
      // Above the graph's own layers. The graph is `position: relative` with no stacking of its own, so
      // a later sibling would paint over it anyway; stated because the reason it works is not visible.
      zIndex: 2,
      p: '200',
      gap: '200',
      ay: 'center',
      wrap: true,
      bg: 'surface-raised',
      // Dressed as the pills above it — the same control size, radius family and shadow — so the
      // canvas's chrome reads as one set rather than a smaller one under a larger.
      r: 'control',
      border: '1px solid border',
      shadow: 'lg',
      // The inset on each side, so a wrapped strip never runs off a narrow canvas.
      maxWidth: 'calc(100% - 2 * var(--we-space-300))',
    },
    children: [
      /*
        One button, not a pair of tabs.

        The state is binary and the button says which reading it will give you — "Tree" while you are on
        freeform, "Freeform" while you are in the tree. A segmented control would spend twice the room
        to say the same thing, in a strip that has to leave the canvas visible.
      */
      // The design system's tooltip rather than the browser's, like every other control over the canvas.
      {
        type: 'we-tooltip',
        props: {
          placement: 'bottom',
          content: {
            $: `${TREE_ON} ? 'Back to freeform — place each card yourself' : 'Arrange these cards as a tree'`,
          },
        },
        children: [
          {
            type: 'we-button',
            props: {
              variant: { $: `${TREE_ON} ? 'soft' : 'ghost'` },
              onClick: { $toggleLocal: 'treeMode' },
            },
            children: [
              { type: 'we-icon', props: { name: { $: `${TREE_ON} ? 'cards-three' : 'tree-structure'` } } },
              { type: 'we-text', props: { variant: 'label' }, children: [{ $: `${TREE_ON} ? 'Freeform' : 'Tree'` }] },
            ],
          },
        ],
      },
      /*
        Whether each card is sized by what it holds — a reading of the canvas in either mode, so it
        sits beside the mode rather than under the tree's $if: off in the tree is the same off on the
        freeform canvas, and a control that moved between the two would not be findable in both.

        Only where the caller asked — see `sized`.
      */
      ...(opts.sized
        ? [
            {
              type: 'we-tooltip',
              props: {
                placement: 'bottom',
                content: {
                  $: `(${SIZE_BY_CONTENTS}) ? 'Cards sized by what they hold — one holding nothing is a dot. Press for one size.' : 'Size each card by what it holds'`,
                },
              },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: { $: `(${SIZE_BY_CONTENTS}) ? 'soft' : 'ghost'` },
                    onClick: { $toggleLocal: 'sizeByContents' },
                  },
                  children: [
                    { type: 'we-icon', props: { name: 'arrows-out-simple' } },
                    { type: 'we-text', props: { variant: 'label' }, children: ['Sized'] },
                  ],
                },
              ],
            } satisfies SchemaNode,
          ]
        : []),
      // The page's other view controls — the workshop's "this call" lens — beside the mode.
      ...(opts.controls ?? []),
      {
        type: '$if',
        props: {
          condition: { $: TREE_ON },
          /*
            No transition on the pickers, and that is a fix rather than an omission.

            A `reveal` on the inline axis animates the group's width from nothing to its natural size —
            and the strip wraps, so a group growing through the available width pushes the last control
            onto a second line and then pulls it back. The strip visibly doubled in height and shrank
            again, in the middle of the one moment that already has every card moving. The mode switch
            is the animation; its controls should simply be there.
          */
          then: {
            type: 'Row',
            props: { gap: '200', ay: 'center', wrap: true },
            children: [
              { type: 'we-divider', props: { orientation: 'vertical', height: '24px' } },
              /*
                Which connection makes a parent.

                Empty is a real answer and the one a space starts at: with no kind chosen the layout
                follows every line, which is right for a canvas whose connections are all one kind and
                is the thing to try first.

                **The unset state is the placeholder, and the way back to it is a button.** A schema
                cannot prepend an "Any connection" row to a mapped list — two lists inside a template
                literal evaluate to a *string*, so the select would render with nothing in it at all —
                and that spelling was live in the record form's own kind picker for exactly as long as
                nobody noticed the picker was empty. `showcase.test.ts` guards against it.
              */
              {
                type: 'we-select',
                props: {
                  fit: true,
                  placeholder: 'Any connection',
                  value: { $: 'local.spine' },
                  options: {
                    $: 'graphTreeSpines({ kinds: local.relationshipKinds, shapes: weApp.recordTypes.spaceDefined, foreign: weApp.spaces.currentDatasetEntities })',
                  },
                  onChange: { $setLocal: 'spine', value: { $: 'event.detail' } },
                },
              },
              {
                type: '$if',
                props: {
                  condition: { $: 'local.spine' },
                  then: {
                    type: 'we-tooltip',
                    props: { placement: 'bottom', content: 'Follow every kind of connection' },
                    children: [
                      {
                        type: 'we-button',
                        props: {
                          variant: 'ghost',
                          square: true,
                          label: 'Follow every kind of connection',
                          onClick: { $setLocal: 'spine', value: '' },
                        },
                        children: [{ type: 'we-icon', props: { name: 'x' } }],
                      },
                    ],
                  },
                },
              },
              {
                type: 'we-select',
                props: {
                  fit: true,
                  value: { $: 'local.order' },
                  options: [
                    { label: 'As arranged', value: 'manual', icon: 'hand-grabbing' },
                    { label: 'Oldest first', value: 'date', icon: 'clock-counter-clockwise' },
                    { label: 'Newest first', value: 'newest', icon: 'clock-clockwise' },
                    { label: 'By signal', value: 'signal', icon: 'chart-bar' },
                  ],
                  onChange: { $setLocal: 'order', value: { $: 'event.detail' } },
                },
              },
              /*
                Which reaction, and only while one is what the order depends on.

                It defaults to the first type the community has rather than to nothing: "By signal"
                with no reaction picked is a state that looks like an order and is not one, and the
                order it would actually give — by date — contradicts the control saying otherwise.
              */
              {
                type: '$if',
                props: {
                  condition: { $: "local.order == 'signal'" },
                  then: {
                    type: 'we-select',
                    props: {
                      fit: true,
                      value: { $: SIGNAL_IN_FORCE },
                      options: {
                        $: 'local.treeSignalTypes.map(t, { label: t.name, value: t.id, icon: t.icon })',
                      },
                      onChange: { $setLocal: 'signalType', value: { $: 'event.detail' } },
                    },
                  },
                },
              },
              voicesControl,
            ],
          },
        },
      },
    ],
  };
}
