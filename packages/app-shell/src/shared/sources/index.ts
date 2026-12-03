/**
 * The functions this host lends to templates, beyond the schema language's built-in library.
 *
 * ## Why a table and not four exports
 *
 * These reach a template as functions in an expression — `calendarMonth({ month: local.month })` —
 * resolved against the `$sources` bag at paint.
 * What neither can do is tell an author the name exists. The graph plugins had exactly this
 * problem: a good protocol, no catalogue in the generated context, so an LLM could not write a
 * globe template. A host function that is not in the context is one an author has to already know.
 *
 * So each entry carries what the generated reference needs — the signature, a sentence, an
 * example — in the same shape `defineFunction` uses for the built-ins, and `@we/ai-context` reads
 * this file to list them beside those. The validator reads the same list, which is how a call to a
 * source stops being a warning and a typo in one starts being.
 *
 * A module that wants to lend a function contributes an entry here for now; when modules become
 * installable it becomes a declaration on the module contract, catalogued the same way.
 */
import { generatedRun } from '@we/entities';
import { type FunctionHost, NO_FUNCTION_HOST } from '@we/module-shared';

import { arrangedBoard } from './arrangedBoard';
import { calendarMonth, calendarMonths, monthLabel, yearLabel } from './calendarMonth';
import { can } from './can';
import { entryFor } from './entryFor';
import { formatJson } from './formatJson';
import { involvement } from './involvement';
import { involvementMenu } from './involvementMenu';
import { reactors } from './reactors';
import { requirementLabel } from './requirementLabel';
import { signalTally } from './signalTally';
import { signalTypesByUse } from './signalTypesByUse';
import { treeSpine, treeSpines } from './treeSpines';
import { voices, voicesParam } from './voices';

export interface HostSource {
  /** The name a template calls. */
  name: string;
  /** Parameter names, in the library's notation — `?` for optional. */
  params: readonly string[];
  /** One sentence for the generated context: what it answers, and with what. */
  doc: string;
  /** A call as an expression would write it. */
  example: string;
  fn: (options: never, host: FunctionHost) => unknown;
}

/**
 * Every entry names its options as one object parameter, because that is how an expression calls
 * them: `monthLabel({ offset: local.offset })`.
 */
export const hostSources: readonly HostSource[] = [
  {
    name: 'can',
    params: ['options'],
    doc: 'Whether the viewer may take an action under the space\'s policy — for hiding what they may not do. Actions are "Entity.create", "Entity.edit", "Entity.delete", and "Entity.relation.add" or ".remove". Pass the record acted on for an edit or a delete, since the answer often depends on who made it. It decides only what to offer: the write is checked again when it is made, and a refused one fails with the reason. Options: policy (spaceStore.policy), action, record.',
    example: "can({ policy: spaceStore.policy, action: 'CollectionBlock.delete', record: post })",
    fn: can,
  },
  {
    name: 'requirementLabel',
    params: ['options'],
    doc: 'What a step or a task state asks to be there first, in the words the app uses for it ("at least 1 comment in response to it"). For a form holding requirements it has not saved yet. Options: entity (comment, call, task, file, link, image, or an entity name), via ("responses", or empty for anywhere in the space), min.',
    example: 'requirementLabel({ entity: local.evidenceEntity, via: local.evidenceVia, min: local.evidenceMin })',
    fn: requirementLabel,
  },
  {
    name: 'calendarMonth',
    params: ['options?'],
    doc: 'The days of a month as rows — { date, day, inMonth, isToday, weekday } — padded to whole weeks. Options: month (YYYY-MM-DD, default today), offset (months from it), weekStartsOn (0 Sunday … 6), fixedWeeks (six rows, default on).',
    example: 'calendarMonth({ offset: local.monthOffset, weekStartsOn: 1 })',
    fn: calendarMonth,
  },
  {
    name: 'calendarMonths',
    params: ['options?'],
    doc: 'The twelve months of the year an offset lands in — { label, month, year, offset, isThisMonth, isShown } — each carrying its own offset from today, for a jump-to-month picker.',
    example: 'calendarMonths({ offset: local.monthOffset })',
    fn: calendarMonths,
  },
  {
    name: 'monthLabel',
    params: ['options?'],
    doc: 'The month a calendar is showing, as "August 2026" in the viewer’s language. Same options as calendarMonth.',
    example: 'monthLabel({ offset: local.monthOffset })',
    fn: monthLabel,
  },
  {
    name: 'yearLabel',
    params: ['options?'],
    doc: 'The year a calendar is showing, on its own. Same options as calendarMonth.',
    example: 'yearLabel({ offset: local.monthOffset })',
    fn: yearLabel,
  },
  {
    name: 'arrangedBoard',
    params: ['options'],
    doc: 'A board worked out from its three subscriptions — { ready, gathers, columns, contents, unplaced, unplacedStates, available, total, involved, filtering, show, dimmed, cardCount, matchedCount, unplacedTotal, rows, cells, rowCounts, workflow, awaiting, awaitingOnly }. columns are the caller’s own column records in the board’s order; contents[columnId] is { label, icon, color, lane, arranged, unarranged, count, shown, matched, order }; unplaced is work no column here shows. Options: board (the record with children hydrated), columns (its kind: "column" children), records (everything in scope), states (spaceStore.taskStates). To read it by who is on the work, also pass involvements (an Involvement query), kinds (spaceStore.involvementTypes), people (the chosen DIDs), me (identity.ownDids — involved is everyone on a card here, the viewer first; people, rows and involved are persons, so somebody on two devices is one face) and show: "dim" lists the others in dimmed and moves nothing; "hide" drops them from arranged, unarranged and unplaced while count stays true and shown says how many are drawn; "rows" adds a row per person plus "nobody" — rows are keys, cells[row][columnId] is { arranged, unarranged, count }. A drag in a column showing only part of itself passes contents[columnId].order to arrangeColumn, so the hidden cards keep their places. Where the space\u2019s states ask for agreement (spaceStore.taskWorkflowEnabled) a card is drawn where its run is, and three more fields answer: workflow[cardId] is { to, approvers, counted, needs, mine, canApprove, approverKind } for a card waiting on a move — counted is how many of approvers count toward needs; awaiting is the cards whose waiting move the viewer\u2019s approval would help; pass awaitingMe: true to draw only those (awaitingOnly says it is on).',
    example:
      'arrangedBoard({ board: first(local.board), columns: local.columns, records: local.pool, states: spaceStore.taskStates }).columns',
    fn: arrangedBoard,
  },
  {
    name: 'entryFor',
    params: ['options'],
    doc: 'Where a task made straight into a state starts — { asks, state }. A state that asks for agreement cannot be the one a task is born in, so asks is true and state is the first that asks for nothing; make the task there, then ask for the state with workflowStore.moveRecord. Otherwise asks is false and state is the one given. Options: to (the state\u2019s slug), states (spaceStore.taskStates), enabled (spaceStore.taskWorkflowEnabled).',
    example: 'entryFor({ to: col.slug, states: spaceStore.taskStates, enabled: spaceStore.taskWorkflowEnabled }).state',
    fn: entryFor,
  },
  {
    name: 'involvement',
    params: ['options'],
    doc: 'Who is on each record, from the Involvement rows — { byNode, answers, dids }. byNode[recordId] is { people, dids, responsible, reviewing, committed, interested, declined, pairs }: people are { did, person, kind, name, semantic, reflexive, icon, color, tone } (did is the key the involvement was written under, person who that key speaks for — look a face up by person), assignees first then reviewers and so on, and tone is the avatar ring the part wears ("warning" for reviewing, empty otherwise) — pass it as an AvatarStack avatar\u2019s tone; the five lists are DIDs grouped by what each kind means, so a renamed or added kind still lands in the right one; dids is everyone not declined, as persons when profiles is given; pairs is every "did|kind" present, for a menu tick with `in`. answers[recordId] is the viewer\u2019s own reflexive answer (going, maybe, …). Options: rows (an Involvement query), types (spaceStore.involvementTypes), me (identity.ownDids — an answer from any of the viewer’s devices is theirs, and they lead the top-level dids), nodes (record ids the top-level dids is limited to).',
    example:
      'involvement({ rows: local.involvements, types: spaceStore.involvementTypes, me: identity.ownDids }).byNode[card.id].responsible',
    fn: involvement,
  },
  {
    name: 'involvementMenu',
    params: ['options'],
    doc: 'The entries of a "who is on this" DropdownMenu for one record: the member a conversation named, when `said` matches exactly one and nobody is doing it yet; "Assign to me" while the viewer is not already on it, then a group per kind the entity is offered that anybody may give (the first open, the rest closed unless somebody holds them), each listing members with their faces — current holders ticked and first, then the viewer, then everyone by name. Every entry carries `kind`, and a toggle `checked`, so one handler serves all: ops.core.setOwnInvolvement when arg.id is the viewer, ops.core.setInvolvement for anybody else, with on: !arg.checked. Options: node, entity, rows (an Involvement query), types (spaceStore.offeredInvolvementTypes), members (identity.memberDids), profiles (identity.profiles — each member is drawn from it), me (identity.ownDids — a member on two devices is one row, ticked whichever device took the part), said (a name somebody said — TaskBlock.assignee).',
    example:
      "involvementMenu({ node: card.id, entity: 'TaskBlock', rows: local.involvements, types: spaceStore.offeredInvolvementTypes, members: identity.memberDids, profiles: identity.profiles, me: identity.ownDids })",
    fn: involvementMenu,
  },
  {
    name: 'signalTally',
    params: ['options'],
    doc: "What a record's reactions say, as one number. With `type`, the number THAT type is read as — a toggle counts, a vote nets out, a rating averages, and a community's own `aggregate` wins unless the mode cannot express it. Without a type, how many people reacted at all: records, never values, since a total summing likes and stars and downvotes is not a number. Retired types still count — somebody reacted, and a total that fell when a vocabulary was tidied would be reporting the tidying. Somebody who reacted from two devices counts once, as their newest. Options: signals (the record's `signals`, hydrated), type (a SignalType row).",
    example: 'signalTally({ signals: row.signals, type: sig })',
    fn: signalTally,
  },
  {
    name: 'reactors',
    params: ['options'],
    doc: 'Who reacted with one type and what each gave — { people, total, unresolved }. `people` are { did, name, avatar, value, mine }, the reader first and then by name; `total` counts everybody before any search, which is what "12 people" says. The record already carries this — `include: { signals: true }` hydrates each Signal\'s author and value — so nothing is fetched; what a schema cannot do is join a DID to a face and a name. `search` narrows by name, and `unresolved` says how many could not be judged because their profile has not arrived. Options: signals (one type\'s signals, hydrated), profiles (identity.profiles), me (identity.ownDids — a reaction given on the reader’s other device is still `mine`), search. Somebody who reacted from two devices is one row, their newest.',
    example:
      'reactors({ signals: filter(row.signals, { signalTypeId: sig.id }), profiles: identity.profiles, me: identity.ownDids })',
    fn: reactors,
  },
  {
    name: 'signalTypesByUse',
    params: ['options'],
    doc: "Reaction types ordered by how many PEOPLE reacted with each, most first — never by what they said, since a total of values cannot compare a rating with a vote and a downvoted type would sort below one nobody has used. Ties keep the order they arrived in, so a panel does not reshuffle as reactions come in. Muted authors are left out of the count. It orders and nothing else: which types a surface draws is a filter, and stays in the schema — which is what keeps an overflow count evaluable, since reordering a list cannot change how long it is. Sorting is here because the expression language has no sort, the grammar is closed, and these types come from a subscription rather than a query that could carry an `order`. Pass `of` — the record's id — and the order SETTLES: it is worked out the first time that record's reactions are drawn and then held, so a reaction somebody withdraws does not slide down the column under their cursor. It has to be held outside the template, because a reaction surface sits inside an `$each` over a query and a subscription hands the renderer fresh objects, which remounts the row and takes any `$localState` with it. Types the settled order has never seen are appended by use, so nothing new is hidden; the order is dropped when the space changes. Options: of (the record whose order this is), types (the rows to order), signals (the record's `signals`, hydrated), muted (identity.mutedDids), limit (keep the first N of that order).",
    example:
      'signalTypesByUse({ of: row.id, types: local.signalTypes.filter(t, !t.retired), signals: row.signals, muted: identity.mutedDids, limit: 4 })',
    fn: signalTypesByUse,
  },
  {
    name: 'voices',
    params: ['options'],
    doc: "Whose reactions a weighted score was made from, as a list a reader turns voices up and down in — { did, name, avatar, cards, mean, weight, share, mine, pretend }, the busiest first. `weight` is how much the voice counts (0–100) and `share` its part of everybody's say. Options: summary (what a GraphView's onSeedSummary reported — the canvas seed's `{ type, voices }`), param (the weights as the address holds them, `did=50,did=0`), profiles (identity.profiles), me (identity.ownDids — a voice from any of the viewer’s devices is theirs).",
    example:
      'voices({ summary: local.voiceSummary, param: local.voices, profiles: identity.profiles, me: identity.ownDids })',
    fn: voices,
  },
  {
    name: 'voicesParam',
    params: ['options'],
    doc: 'The weights address form with one voice changed — options param, did and weight (0–100) — or, with only (a DID) and voices (the listed rows), every voice at nothing but that one. A voice back at full is left out, so putting everything back leaves a clean address. Pass me (identity.ownDids) so the viewer’s own voice is written under the one key every computer of theirs reads, and what another of their computers left is cleared.',
    example: 'voicesParam({ param: local.voices, did: voice.did, weight: event.detail, me: identity.ownDids })',
    fn: voicesParam,
  },
  {
    name: 'formatJson',
    params: ['options'],
    doc: 'A JSON string indented for reading, or the text unchanged when it will not parse — which is the case worth showing rather than swallowing. Options: text. For displaying a stored blob (an interpretation pass\u2019s prompt and response); a schema has no JSON.stringify of its own.',
    example: 'formatJson({ text: pass.prompt })',
    fn: formatJson,
  },
  {
    name: 'treeSpines',
    params: ['options'],
    doc: 'The choices a tree-mode spine picker offers: the space\'s named connection kinds, then every typed relation the installed models declare, grouped under "Model relations" and spelled rel:Class.prop — plus rel:* for all of them. Pass kinds (a RelationshipType query), shapes (shapeStore.spaceShapes) and foreign (datasetStore.currentDatasetEntities).',
    example:
      'treeSpines({ kinds: local.relationshipKinds, shapes: shapeStore.spaceShapes, foreign: datasetStore.currentDatasetEntities })',
    fn: (options: unknown) => treeSpines(options ?? {}),
  },
  {
    name: 'treeSpine',
    params: ['options'],
    doc: "A tree spine as the tree reads it, from the picker's value (local.spine): its kind — any, relationship (with id) or relation (with class and prop for one, without for all) — and selector (the forest layout's spine), offSpine (the when of a rule drawing the other lines faint; absent for any) and relations (whether the canvas seed should draw the models' relations). The one reader of the spelling, so pass this rather than local.spine to anything that needs the spine. Options: value.",
    example: 'treeSpine({ value: local.spine }).selector',
    fn: (options: unknown) => treeSpine(options ?? {}),
  },
  {
    name: 'generatedRun',
    params: ['options'],
    doc: 'Whether a model made a record: { by: "run", run } naming the run that wrote it (a transcribed line, a record an interpretation pass or an agent made, a reply in the editor\u2019s chat), or null for what a person made. Reads the record\u2019s own generatedBy, as an id or an included record, so it needs no query. Ask this rather than reading the relation. Options: record.',
    example: "generatedRun({ record: post }) ? 'Written by AI' : ''",
    fn: (options: unknown) => generatedRun(((options ?? {}) as { record?: object }).record ?? {}) ?? null,
  },
];

/**
 * The registry as the renderer's `$sources` bag expects it: name to function, each called with the
 * options a template wrote and `host` — who each DID speaks for, which no option can carry. Without
 * a host every DID is its own person.
 */
export function hostSourceBag(host: FunctionHost = NO_FUNCTION_HOST): Record<string, (options: unknown) => unknown> {
  return Object.fromEntries(
    hostSources.map((source) => {
      const fn = source.fn as (options: unknown, host: FunctionHost) => unknown;
      return [source.name, (options: unknown) => fn(options, host)];
    }),
  );
}
