/**
 * Which sections a space has, resolved — as pure functions.
 *
 * Pure for the reason the dock layout kernel is: this is the part with real edge cases and no way to see
 * them in a render. A section list that silently drops an id, loses its order, or hands two views
 * the same segment produces a page that looks fine and navigates wrongly, and the difference between
 * right and wrong is never visible on screen — only in the list.
 *
 * The three inputs are the three layers, and keeping them as arguments rather than reading them from
 * a store is what makes the settings page possible: it answers these questions for spaces the agent
 * is not standing in, so nothing here may reach for "the current space".
 */
import type { ResolvedView, TemplateSchema } from '@we/schema-shared';

/** One section, with both layers' answers — what a settings list renders. */
export interface ViewSetting {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** The community's decision for this space — shared with every member. */
  enabled: boolean;
  /** This agent's decision, here. Private. Positively phrased so a switch binds to it directly. */
  visible: boolean;
  /** Compiled into this build, as opposed to installed. */
  builtIn: boolean;
}

/**
 * The sections a stored `Space.enabledViews` value says, or the fallback.
 *
 * Three rules, and each exists because of what its opposite would do:
 *
 * - **Unset means "not decided", never "none".** Every space predating views has no value here, so
 *   reading empty as "none" would land as every existing space losing every tab at once.
 * - **Not a list is a corrupt setting, not a decision.** Same fallback, plus a warning — such a
 *   value is a bug somewhere, and answering it with "this space has no sections" hides the bug
 *   behind a plausible-looking empty nav.
 * - **Order is content.** The stored list is the nav order, so it is preserved exactly rather than
 *   sorted or re-derived.
 *
 * Ids naming a view this build does not have are dropped rather than rendered as a dead tab, but
 * **only from the resolved list** — the stored value keeps them. A space configured where the globe
 * ships, opened where it does not, is missing that section and nothing else; open it somewhere the
 * view exists and it is back. Pruning the stored list here would make that one-way.
 */
export function resolveEnabledViews(
  stored: unknown,
  known: (id: string) => boolean,
  fallbackOrder: string[],
): string[] {
  if (Array.isArray(stored)) return stored.filter((id): id is string => typeof id === 'string').filter(known);
  if (stored !== undefined && stored !== null && stored !== '') {
    console.warn('space.enabledViews is not a list; falling back to the bundled set');
  }
  return fallbackOrder.filter(known);
}

/**
 * Put back the ids this build does not know, where they were.
 *
 * ## The one-way pruning this exists to prevent
 *
 * `resolveEnabledViews` drops an unknown id from the *resolved* list and says, in its own docblock,
 * that the stored value keeps it — so a space configured where the globe ships, opened where it does
 * not, is missing that section and nothing else. That promise held right up until somebody flicked a
 * switch: `setViewEnabled` and `reorderViews` both start from the resolved list and write it back,
 * which persists the pruning. One member on an older build toggling one section removed every
 * section that build had never heard of, for the whole community, permanently.
 *
 * So a write starts from the resolved list — that is what the toggle acted on — and this restores
 * the unknown ids at their stored indices before it is persisted. Position matters because the list
 * *is* the nav order: an unknown section reappearing at the end when the build that has it comes
 * back would be a silent reordering of somebody else's arrangement.
 *
 * `stored` is the raw list, unfiltered. Ids present in `next` are never duplicated.
 */
export function preserveUnknownViews(next: string[], stored: string[], known: (id: string) => boolean): string[] {
  const unknown = stored.map((id, index) => ({ id, index })).filter((entry) => !known(entry.id));
  if (!unknown.length) return next;

  const carried = new Set(next);
  const out = [...next];
  // Ascending, so each insertion lands before the ones after it and the stored order is reproduced.
  for (const { id, index } of unknown) {
    if (carried.has(id)) continue;
    out.splice(Math.min(index, out.length), 0, id);
    carried.add(id);
  }
  return out;
}

/** The ids a stored list holds — of exclusions, say. Anything that is not a list holds none. */
export function idListOf(stored: unknown): string[] {
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
}

/**
 * Every view that could render here, each with the segment it will always be at.
 *
 * **This, not the enabled list, is what the route table is built from** — and the distinction is the
 * whole reason this function exists separately.
 *
 * Keying the routes on which sections are *switched on* meant that turning one off rebuilt the route
 * table, which remounts the main Router, which takes `TemplateLayout` and therefore the whole shell
 * overlay down with it. A member removing a section from that space's settings page lost their
 * scroll position, any open editor and every piece of in-flight form state — because a switch had
 * been wired, indirectly, to "rebuild the application".
 *
 * Which views *exist* changes when one is installed or uninstalled, which is rare and genuinely
 * structural. Which are switched on changes whenever somebody flicks a switch. Building the table
 * from the first and filtering it with the second means a toggle costs a re-render of a nav strip
 * and nothing else.
 *
 * Segments are assigned over the whole available set in a stable order, so a view's address does
 * not move when the community reorganises — the property that makes a shared link keep working.
 *
 * `claimFirst` is the space's own sections, in the space's order. They take their segments before
 * anything else, because what else is available differs from member to member: it includes the
 * designs each person has installed. Without it, a member who had installed Everyday found
 * Slackwater's Programme at `slackwater--programme` while everybody else had it at `programme`, and
 * a link one of them shared opened the wrong page for the other.
 */
export function resolveRoutableViews(
  available: Map<string, TemplateSchema>,
  order: string[],
  claimFirst: readonly string[] = [],
): ResolvedView[] {
  // Registry order first, then anything installed beyond it, so the dedup below is deterministic.
  const ids = [
    ...order.filter((id) => available.has(id)),
    ...[...available.keys()].filter((id) => !order.includes(id)),
  ];
  const taken = new Set<string>();
  const segments = new Map<string, string>();
  /*
    Two views can want the same segment — one installed beside a built-in that already has it, or a
    fork that kept its parent's. First keeps it; the later one falls back to its id, unique by
    construction. Renaming silently beats the alternative: a duplicate path makes the router match
    whichever route it reaches first, so one section would be unreachable with nothing on screen to
    say which, or why.
  */
  const claim = (id: string) => {
    if (segments.has(id) || !available.has(id)) return;
    let segment = available.get(id)!.meta?.segment || id;
    if (taken.has(segment)) segment = id;
    taken.add(segment);
    segments.set(id, segment);
  };
  claimFirst.forEach(claim);
  ids.forEach(claim);

  return ids.map((id) => ({ id, segment: segments.get(id)!, schema: available.get(id)! }));
}

/**
 * The sections this space actually offers this agent, in the order it wants them.
 *
 * Community layer, minus this agent's hidden ones. Segments come from {@link resolveRoutableViews}
 * rather than being re-derived, so the nav strip cannot link somewhere the route table has no route
 * for — which is exactly what re-deriving them from a filtered list would eventually produce.
 *
 * Deliberately **not** intersected with an "installed by me" layer the way modules are. A module is
 * a capability an agent chooses to run; a section is part of what the space *is*, and letting a
 * missing personal install remove one would mean two members opening the same URL and one of them
 * getting a 404.
 */
export function resolveSpaceViews(opts: {
  routable: ResolvedView[];
  /** `Space.enabledViews` as stored. */
  enabled: unknown;
  hidden: string[];
  fallbackOrder: string[];
}): ResolvedView[] {
  const byId = new Map(opts.routable.map((view) => [view.id, view]));
  const hidden = new Set(opts.hidden);

  return resolveEnabledViews(opts.enabled, (id) => byId.has(id), opts.fallbackOrder)
    .filter((id) => !hidden.has(id))
    .map((id) => byId.get(id)!);
}

/**
 * Every available section with both layers' answers, for one space.
 *
 * Both travel together for the reason the modules list does: "the community turned this off" and
 * "you hid it for yourself" are different situations with different remedies, and a single boolean
 * cannot tell them apart — it would sit in the "off" position for two reasons and offer the same,
 * wrong, fix for both.
 */
export function viewSettings(opts: {
  /** `Space.enabledViews` as stored. */
  enabled: unknown;
  hidden: string[];
  available: Map<string, TemplateSchema>;
  fallbackOrder: string[];
  isBuiltIn: (id: string) => boolean;
}): ViewSetting[] {
  const enabledOrder = resolveEnabledViews(opts.enabled, (id) => opts.available.has(id), opts.fallbackOrder);
  const enabled = new Set(enabledOrder);
  const hidden = new Set(opts.hidden);

  /*
    The space's own order first, then everything it does not have.

    This used to iterate the available map, which is registry order — so the settings list showed one
    order and the nav showed another, and the two disagreed the moment anybody reordered anything.
    Worse, the list is what a drag reads its result from: reordering against a list that was never
    showing the real order wrote an order nobody had arranged.

    A section the space does not have has no position, so there is nothing to sort it by. Registry
    order is the honest answer for that group, and keeping it separate is what lets the drag zone
    hold only the sections that *have* an order.
  */
  const rest = [...opts.available.keys()].filter((id) => !enabled.has(id));

  return [...enabledOrder, ...rest].map((id) => {
    const schema = opts.available.get(id)!;
    return {
      id,
      name: schema.meta?.name ?? id,
      description: schema.meta?.description ?? '',
      icon: schema.meta?.icon || 'square',
      enabled: enabled.has(id),
      visible: !hidden.has(id),
      builtIn: opts.isBuiltIn(id),
    };
  });
}
