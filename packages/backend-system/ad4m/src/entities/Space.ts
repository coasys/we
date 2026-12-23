/**
 * GENERATED from src/manifest/Space.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { fileToDataUri, Flag, HasMany, HasManyMethods, HasOne, Model, Property } from '@coasys/ad4m';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { CollectionBlock } from './CollectionBlock';
import { LocationBlock } from './LocationBlock';
import { SpaceLandmark } from './SpaceLandmark';
import { TaskState } from './TaskState';
import { TypeStyle } from './TypeStyle';
import { WeNode } from './WeNode';

@Model({ name: 'Space', namespace: 'we://' })
export class Space extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Space' })
  flag: string = '';

  @Property({ through: 'we://uuid' })
  uuid: string = '';

  @Property({ through: 'we://url' })
  url?: string;

  @Property({ through: 'we://name', required: true })
  name: string = '';

  /**
   * Not `required`, deliberately. Required would mean the constructor writing the literal
   * `uninitialized` for every space made without a description, and that text then shows under the
   * space's name and in its settings. Left unset, nothing is written and the space reads empty.
   */
  @Property({ through: 'we://description' })
  description: string = '';

  @Property({ through: 'we://discovery' })
  discovery: string = 'hidden';

  @Property({ through: 'we://image', resolveLanguage: FILE_STORAGE_LANGUAGE, transform: fileToDataUri })
  avatar?: string;

  @Property({ through: 'we://thumbnail', resolveLanguage: FILE_STORAGE_LANGUAGE, transform: fileToDataUri })
  coverImage?: string;

  /**
   * The hue, 0–359, the space's generated tile and cover are drawn in, chosen by the community.
   * Absent means the hue its id gives, which is what every space drew before this existed — so a
   * space nobody has coloured looks exactly as it did. A picture, where there is one, still wins.
   */
  @Property({ through: 'we://hue', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  hue?: number;

  @Property({ through: 'we://default_template_id' })
  defaultTemplateId: string = '';

  @Property({ through: 'we://default_theme_id' })
  defaultThemeId: string = '';

  /**
   * Which feature modules this community has turned on, as a list of module ids.
   *
   * **Empty means "not decided", not "none".** A space created before this field existed, or by an
   * agent who never opened the setting, must keep rendering the chrome it always had — so an unset
   * value falls back to the modules the deployment's seed activated. Treating empty as "none" would
   * silently strip existing spaces of every module the moment this shipped.
   *
   * A value rather than a relation because the values are ids from the seed, not records in the
   * space. Written whole, so two people toggling at the same moment keep only the later list — the
   * trade every setting here makes, and the right one for something pressed occasionally.
   */
  @Property({ through: 'we://enabled_modules' })
  enabledModules?: unknown;

  /**
   * Which sections this community's spaces have, and in what order — a list of view ids.
   *
   * The community's decision, exactly as `enabledModules` is: every member sees the same
   * sections, because "what is in this space" is a fact about the space rather than a preference
   * about it. An agent's own hiding lives in `SpacePreference.hiddenViews`, which is private.
   *
   * **Empty means "not decided", not "none"** — the same rule, and it exists for the same
   * reason. A space that predates views must show the sections it always had, so an unset value
   * falls back to the deployment's bundled set in seed order. Reading empty as "none" would land
   * as every existing space silently losing every tab.
   *
   * Ordered, and the order is the nav order: this is the one field a community reorders its own
   * sections by. A value rather than a relation because the values are ids from a registry or a
   * marketplace, not records in the space.
   */
  @Property({ through: 'we://enabled_views' })
  enabledViews?: unknown;

  /**
   * Which view each of the space template's view slots shows here when a reader has chosen none —
   * slot id to view id. The community's rung of a slot's choice, between a reader's (in the
   * address) and the template's own default. A slot that takes any record keys its choice by
   * type, `<slot>:<Entity>[:<kind>]`. Empty, or a slot missing from it, means the template's own.
   */
  @Property({ through: 'we://slot_views' })
  slotViews?: unknown;

  /**
   * The space's own calendars, id to calendar document: the units of time it keeps besides the
   * Gregorian one (a festival year, a sprint cycle, a school's terms). Read by templates through
   * the `calendar` host functions, which take a document or the id of a shipped example. A value
   * rather than records because a calendar is read whole, every time, by everyone, and changed
   * rarely, as one thing. A document that does not read is kept but places nothing.
   */
  @Property({ through: 'we://calendars' })
  calendars?: unknown;

  /**
   * The views the space has put in its sidebar's Space list, under the Feed and the calls, in order
   * — each as `<slot id>|<view id>`, the pair a view row names. Every member sees the same list: what the
   * space lists is a fact about the space, as `enabledViews` is. Not `enabledViews`: that list is the
   * space's routable sections, and a slot's view is not one — a view a slot shows has no section of
   * its own, and putting its id there would add a tab. A value rather than a relation, for the same
   * reason as there: the ids come from a registry, not from records in the space. Empty means none placed.
   */
  @Property({ through: 'we://placed_views' })
  placedViews?: unknown;

  /**
   * The apps and kits the space was set up for, by bundle id, in the order they came: what its
   * Social DNA lists as its own. Kits can share record types and flows, so what the space holds
   * cannot say which of them it was set up for. A value rather than a relation, as `placedViews`.
   * Empty means not recorded: a space set up before this was kept is told by what it holds.
   */
  @Property({ through: 'we://bundles' })
  bundles?: unknown;

  /**
   * Which candidate models a new collection here starts out interpreting — a call, a channel, the
   * space's own collection — as a list of entity names.
   *
   * The middle of three layers. `EntitySchema.extractable` says what is a candidate at all —
   * a question about whether an LLM *could* mint one, answered by the codebase; this says which
   * of them a new conversation here begins with, which is a question about what this community
   * talks about and is nobody else's to answer. Each collection then holds its own list
   * (`CollectionBlock.extractionTargets`), copied from this when it is made.
   *
   * **A default, not a live setting.** Changing it changes what the *next* collection starts
   * with; a call already under way keeps the list its participants have, so nobody's meeting
   * changes underneath them because somebody edited the space. A collection that was made
   * without a copy (by an app that did not know to write one) falls back to this at read time.
   *
   * **Empty means "not decided", not "none"** — the `enabledModules` rule, and it matters more
   * here than anywhere: reading empty as none would make every space that predates this field
   * silently stop extracting, with nothing on screen to say why. An unset value falls back to
   * the two classes that were hardcoded before this existed (`TaskBlock`, `EventBlock`), so
   * nothing regresses; the first toggle writes the resolved list and the community owns it
   * thereafter.
   *
   * A value rather than a relation because the values are entity *names* — there is no record
   * to point at. Same shape as `enabledModules` and `enabledViews`.
   */
  @Property({ through: 'we://extraction_targets' })
  extractionTargets?: unknown;

  /**
   * Whether a new collection here is interpreted as it grows — a call as it happens, a channel as
   * messages arrive. A default, copied onto each collection when it is made
   * (`CollectionBlock.autoExtract`), for the reason `extractionTargets` gives.
   *
   * On by default. It was off, on the reasoning that a pass spends somebody's LLM budget and a
   * community should opt in — which reads well and played badly: extraction is the feature, and
   * a space arrived with it silently disabled, so the ordinary first experience was a call that
   * transcribed and extracted nothing, with the reason two screens away. Nobody turns on a thing
   * they have not seen work.
   *
   * The budget argument survives where it is actually true: this is a *space* setting, so a
   * community can switch it off for everyone, and it does nothing at all on a node with no model
   * configured — `available` answers that separately and refuses first.
   */
  @Property({ through: 'we://auto_interpret', datatype: 'http://www.w3.org/2001/XMLSchema#boolean' })
  autoInterpret: boolean = true;

  /**
   * How deep a conversation here may go: `fractal` (a reply may be replied to) or `flat` (only
   * the record itself may be).
   *
   * **A reading, not a shape.** Replies are always stored as a tree — a reply hangs off whatever
   * it answers through `we://response`, which is true of a post, a block, a drawn connection and
   * another reply alike. This says only what may be *added*, so a community that switches to
   * flat keeps showing the nesting it already has rather than silently redrawing a hierarchy as
   * a list, and switching back loses nothing. Nothing migrates, because nothing about the data
   * depends on it.
   *
   * A field here rather than a `ModuleSetting`, and the distinction is the one `moduleSettings`
   * draws below: that field exists so a *module* stops adding columns to this entity on its own
   * behalf, and setting groups are built from what registered modules declare. Threads are not a
   * module — `responses` is on `WeNode`, so every record in WE has them whatever is installed —
   * so there is no group to hang this on and nothing to uninstall it with. It sits beside
   * `autoInterpret` for the same reason: a core capability whose scope is the community's to
   * decide.
   *
   * Defaults to `fractal`, which is what every surface did before the setting existed.
   */
  @Property({ through: 'we://thread_mode', options: [{ value: 'fractal' }, { value: 'flat' }] })
  threadMode: string = 'fractal';

  /**
   * What this community decides about each capability's settings, as an object keyed by group.
   *
   * `{ "<group>": { "<key>": value } }`, where a group is a module id or a capability the host
   * declares. One field rather than one per setting: `autoInterpret` and `extractionTargets` are
   * here as bespoke columns already, and every capability that wanted an opinion added another — a core entity accreting a field on behalf of a module is
   * the shape this replaces.
   *
   * **Absent means "no opinion"**, never "off" — the same rule as `enabledModules`. A level says
   * nothing until somebody sets something, and the resolver takes the most specific level that
   * has an opinion. See `moduleSettings.ts` in the app shell for the order and for how a
   * `restrict` setting differs.
   *
   * ## Those two columns are staying, and this is not an oversight
   *
   * This field replaced the *shape*, not the instances of it. This resolver answers along one axis, **who is asking**: deployment → agent
   * everywhere → community here → agent here, most specific wins. `autoInterpret` and
   * `extractionTargets` are not answers along that axis at all: they are the defaults a new
   * collection copies, and the decision that matters is then the collection's own — held on the
   * collection (`CollectionBlock.autoExtract`) and belonging to whoever is in that conversation.
   * Migrating them here would typecheck, pass, and silently turn a starting point into a setting
   * that overrules every conversation.
   *
   * What was worth fixing is fixed: a capability that wants a setting today declares a
   * `ModuleSetting` and gets a resolved value and a rendered control, so there is no fourth
   * column coming. **Revisit the subject axis when a second capability wants a per-subject
   * override** — one is not evidence the resolver needs one. Recording is the one to watch.
   */
  @Property({ through: 'we://module_settings' })
  moduleSettings?: unknown;

  /**
   * The workflows this space has put away, by name — a list. An archived workflow is kept, so the
   * records going through it still show and can still finish, but it is not offered for starting
   * on anything new and is listed apart.
   *
   * A property of the space rather than of the workflow, because archiving is how this community
   * arranges its workflows, not part of what a workflow is: the backend holds the definition, and a
   * definition knows nothing about being put away. A value rather than a relation for
   * `enabledViews`' reason — the values are names, not records.
   */
  @Property({ through: 'we://archived_workflows' })
  archivedWorkflows?: unknown;

  /**
   * How a task may move between this space's states, in their order: empty for anywhere (a board
   * lets a card go to any column), `next` for on to the next state only, `next-and-back` for on or
   * back one. Anything but empty runs the states as a workflow, so a move it does not allow is refused
   * on the board rather than made.
   */
  @Property({
    through: 'we://task_workflow_rule',
    options: [{ value: '' }, { value: 'next' }, { value: 'next-and-back' }],
  })
  taskWorkflowRule: string = '';

  @HasOne(() => LocationBlock, { through: 'we://location' })
  location?: LocationBlock;

  /**
   * The order this community reads its task states in — and only the order.
   *
   * Position hints over a membership defined elsewhere, the same shape a board's `children` have
   * over the tasks a state gathers, and the same shape AD4M's ordering entries have over the
   * links they order. A state is a state because a `TaskState` record exists, not because it is
   * listed here; one that is not listed still appears, after the ones that are, sorted by what it
   * counts as.
   *
   * That is what keeps reordering safe on a shared space. It is a relation rather than a number
   * on each state, so two people dragging columns at the same moment converge instead of writing
   * the same position and losing one of the answers — which is the whole reason this relation is
   * `ordered` and the reason a `position` scalar was refused.
   */
  @HasMany(() => TaskState, { through: 'we://task_state_order', ordering: { strategy: 'linkedList' } })
  taskStates: string[] = [];

  /**
   * The colour this community draws each kind of thing in — its key.
   *
   * `TypeStyle` was written for one board, on the argument that two boards legitimately
   * disagree about what a task looks like. True, and it left the more common question with no
   * home: "tasks are blue *here*", meaning in this space, so that a canvas made tomorrow starts
   * out coloured the way every other one is. A canvas can still carry its own records in front
   * of these; this is what they fall back to. The same shape as `taskStates` — a vocabulary
   * decision, one record per fact, so two people colouring two kinds at once are two writes.
   *
   * The predicate is `we://type_style`, the way `we://signal` is for a node's signals.
   */
  @HasMany(() => TypeStyle, { through: 'we://type_style' })
  typeStyles: string[] = [];

  /**
   * The space collection: the one collection everything top-level in this space hangs off.
   *
   * Calls, loose messages, posts, channels, extracted items and the canvas record are its
   * children, so "what is in this space" is one containment walk rather than "every record with
   * no parent" — which cannot tell top-level content from an orphan, and has no polymorphic read.
   *
   * The host makes it in every space, in `createSpace`, before anything else. It is a
   * `CollectionBlock` (the root channel, `kind: 'channel'`) rather than containment on this record because the
   * machinery extraction needs — passes, `extracted`, a board, `mode` — already lives there, and
   * because this record is identity and settings and is copied to the discovery space, which the
   * space's contents must never be.
   *
   * Its own relation rather than a landmark (`landmarks`), because it is structural rather than chosen:
   * queries scope through it, and no starter can remove it.
   */
  @HasOne(() => CollectionBlock, { through: 'we://root' })
  root?: CollectionBlock;

  /**
   * The records this space names as its landmarks — its canvas, say. One `SpaceLandmark` per landmark. Read
   * through `spaceStore.landmarks`; see `SpaceLandmark` for why it is shaped this way.
   */
  @HasMany(() => SpaceLandmark, { through: 'we://space_landmark' })
  landmarks: string[] = [];
}

export interface Space extends HasManyMethods<'taskStates'> {
  /** Generated by @HasOne — links a new LocationBlock as this space's location. */
  setLocation(value: Pick<LocationBlock, 'id'>): Promise<void>;
  /** Generated by @HasOne — links a new CollectionBlock as this space's root. */
  setRoot(value: Pick<CollectionBlock, 'id'>): Promise<void>;
}
