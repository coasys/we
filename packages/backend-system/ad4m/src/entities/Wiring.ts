/**
 * GENERATED from src/manifest/Wiring.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';

/**
 * Which of this space's roles and kinds of involvement fill the slots an app's workflows name.
 *
 * An app cannot know what a community calls its positions, so its workflows do not name a role or a
 * kind of involvement by the space's slug. They name a **slot** the app declares — `reviewer`, with a
 * line saying what it is for — and the space says what fills it here: its `maintainer` role, or the
 * people `reviewing` a task. Two apps' `reviewer` slots never collide; each is wired on its own.
 *
 * One record per app set up in the space, holding every slot it declares, wired or not:
 *
 * - a **role slot** is filled by one of the space's roles, by its slug: the people holding it count;
 * - a **part slot** is filled by one of the space's kinds of involvement, by its slug: the people
 *   holding that part in the record being moved count.
 *
 * A slot with nothing filling it is **unwired**: it matches nobody, and a move into a step that
 * counts it is refused until somebody wires it.
 *
 * ## Versions, never edits
 *
 * Append-only, as {@link Policy} versions and {@link RoleGrant}s are: rewiring writes a new record
 * for the app, and the newest one for it is in force. Every write to a wiring is the one governance
 * action `Wiring.edit`, which no wildcard reaches — a line opening everything to members must not let
 * them decide whose agreement counts. Who rewired and when come from the base.
 *
 * ## Why the plain base rather than `WeNode`
 *
 * Vocabulary, like {@link Role}: nobody replies to a wiring.
 */
@Model({ name: 'Wiring', namespace: 'we://' })
export class Wiring extends Ad4mModel {
  /** Append-only: once written, a record of this type is never edited or deleted. */
  static readonly appendOnly = true;

  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Wiring' })
  flag: string = '';

  /** The app whose slots these are, by its id. */
  @Property({ through: 'we://wired_bundle', required: true })
  bundle: string = '';

  /**
   * Every slot the app declares, in its order, as `{ slot, kind, hint?, to?, uses }`: `kind` is
   * `role` or `part`, `to` the slug of the role or kind of involvement filling it (absent: unwired),
   * and `uses` the steps of the app's workflows that count it, as `{ workflow, state }`, so a
   * rewiring reaches them without the app being on the device that rewires.
   */
  @Property({ through: 'we://wired_slots', required: true })
  slots?: unknown;
}
