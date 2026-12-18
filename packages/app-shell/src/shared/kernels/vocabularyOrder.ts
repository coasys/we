/**
 * A community's vocabularies as every screen reads them: its task states and its kinds of involvement,
 * each row normalised from what the space stores, in one order every host draws. Data in, data out — no
 * stores, no reactivity, no imports — so a second host can implement it against the recorded vectors
 * beside this file (`vectors/vocabularyOrder.json`) or run it as is.
 *
 * **Task states** are ordered by the community's own arrangement where it has one (`Space.taskStates`,
 * handed in as `order`, a list of state ids), and otherwise by what a state counts as — what is coming,
 * what is happening, what is stuck, what is finished, what was dropped. That is the only ordering that
 * means anything across communities. A state the order does not mention is not dropped: it follows the
 * ones it does, which is what lets a newly named state appear at all without anybody arranging the
 * columns first.
 *
 * **Kinds of involvement** are ordered by what they mean — who is doing it, who is checking it, who is
 * coming, who might, who will not. A kind with no slug names nothing an involvement could hold, so it is
 * left out.
 *
 * **Ties** are broken by `slug`, then by `id`, both compared by code point, so two hosts holding the same
 * records draw them in the same order whatever order the records arrived in, and whatever the reader's
 * locale.
 *
 * **Normalising.** A field a record does not hold reads as its default: a semantic this does not know
 * reads as the first one (`open`, `responsible`), a name as the slug, a slug as the one the name derives
 * (lower case, every character but a–z, 0–9, whitespace and '-' dropped, the ends trimmed, each run of
 * whitespace one '-'), approvals as 1 (a whole number from 1 to {@link MAX_APPROVALS}), an approver kind
 * as anybody's (''), and `retired` as false. A kind's `appliesTo` is a list of entity names, empty for
 * every kind of record; one stored as a single comma-separated string is read by splitting it.
 *
 * **Offered** is the same list without the retired rows: a state or a kind the community has stopped
 * using is not offered, though work already in one keeps it.
 */

/** What `TaskState.semantic` may hold, in the reading order a list uses. */
export const TASK_STATE_SEMANTICS = ['open', 'active', 'blocked', 'done', 'cancelled'] as const;
export type TaskStateSemantic = (typeof TASK_STATE_SEMANTICS)[number];

/** What `InvolvementType.semantic` may hold, in the reading order a list uses. */
export const INVOLVEMENT_SEMANTICS = ['responsible', 'reviewing', 'committed', 'interested', 'declined'] as const;
export type InvolvementKindSemantic = (typeof INVOLVEMENT_SEMANTICS)[number];

/** The most approvals a state may ask for. Past this a number is a typo, not a policy. */
export const MAX_APPROVALS = 20;

/** A `TaskState` record as stored. Every field but `id` may be missing or of the wrong type. */
export interface StoredTaskState {
  id: string;
  slug?: unknown;
  name?: unknown;
  semantic?: unknown;
  icon?: unknown;
  color?: unknown;
  retired?: unknown;
  approvals?: unknown;
  approverKind?: unknown;
  evidence?: unknown;
}

/** An `InvolvementType` record as stored. */
export interface StoredInvolvementKind {
  id: string;
  slug?: unknown;
  name?: unknown;
  semantic?: unknown;
  reflexive?: unknown;
  appliesTo?: unknown;
  icon?: unknown;
  color?: unknown;
  retired?: unknown;
}

/** What must be there before a task enters a state. */
export interface EvidenceRow {
  entity: string;
  /** Conditions the records must meet, where the requirement names any. */
  where?: Record<string, string | number | boolean>;
  /** The relation the task holds them through, or '' for anywhere. */
  via: string;
  min: number;
}

export interface TaskStateRow {
  id: string;
  slug: string;
  name: string;
  semantic: TaskStateSemantic;
  icon: string;
  color: string;
  retired: boolean;
  approvals: number;
  approverKind: string;
  evidence: EvidenceRow[];
}

export interface InvolvementKindRow {
  id: string;
  slug: string;
  name: string;
  semantic: InvolvementKindSemantic;
  reflexive: boolean;
  appliesTo: string[];
  icon: string;
  color: string;
  retired: boolean;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const slugOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A state's approvals: a whole number from 1 to {@link MAX_APPROVALS}, 1 where none is stored. */
export function approvalCount(stored: unknown): number {
  const n = Math.floor(Number(stored ?? 1));
  return Number.isFinite(n) ? Math.min(MAX_APPROVALS, Math.max(1, n)) : 1;
}

/** Conditions a stored evidence requirement carries, when they are plain values — anything else reads as none. */
function whereOf(raw: unknown): Record<string, string | number | boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const kept = Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string | number | boolean] =>
    ['string', 'number', 'boolean'].includes(typeof e[1]),
  );
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** A state's stored evidence requirements, read leniently: an entry without an entity is skipped. */
export function evidenceOf(stored: unknown): EvidenceRow[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((raw): EvidenceRow[] => {
    if (!raw || typeof raw !== 'object') return [];
    const entry = raw as { entity?: unknown; via?: unknown; min?: unknown; where?: unknown };
    if (typeof entry.entity !== 'string' || !entry.entity) return [];
    const where = whereOf(entry.where);
    return [
      {
        entity: entry.entity,
        ...(where ? { where } : {}),
        via: text(entry.via),
        min: typeof entry.min === 'number' && entry.min >= 1 ? Math.floor(entry.min) : 1,
      },
    ];
  });
}

/** A kind's `appliesTo` as a list: a stored list as it is, a stored string split on commas. */
export function parseAppliesTo(raw: unknown): string[] {
  const names = Array.isArray(raw)
    ? raw.filter((name): name is string => typeof name === 'string')
    : text(raw).split(',');
  return names.map((name) => name.trim()).filter(Boolean);
}

function taskStateRow(stored: StoredTaskState): TaskStateRow {
  const slug = text(stored.slug) || slugOf(text(stored.name));
  const semantic = text(stored.semantic);
  return {
    id: stored.id,
    slug,
    name: text(stored.name) || slug,
    semantic: (TASK_STATE_SEMANTICS as readonly string[]).includes(semantic) ? (semantic as TaskStateSemantic) : 'open',
    icon: text(stored.icon),
    color: text(stored.color),
    retired: Boolean(stored.retired),
    approvals: approvalCount(stored.approvals),
    approverKind: text(stored.approverKind),
    evidence: evidenceOf(stored.evidence),
  };
}

function involvementKindRow(stored: StoredInvolvementKind): InvolvementKindRow {
  const slug = text(stored.slug) || slugOf(text(stored.name));
  const semantic = text(stored.semantic);
  return {
    id: stored.id,
    slug,
    name: text(stored.name) || slug,
    semantic: (INVOLVEMENT_SEMANTICS as readonly string[]).includes(semantic)
      ? (semantic as InvolvementKindSemantic)
      : 'responsible',
    reflexive: Boolean(stored.reflexive),
    appliesTo: parseAppliesTo(stored.appliesTo),
    icon: text(stored.icon),
    color: text(stored.color),
    retired: Boolean(stored.retired),
  };
}

const bySlugThenId = (a: { slug: string; id: string }, b: { slug: string; id: string }) =>
  byCodePoint(a.slug, b.slug) || byCodePoint(a.id, b.id);

export interface TaskStateOrderInput {
  /** The space's `TaskState` records. */
  states: readonly StoredTaskState[];
  /** The community's order, as state ids (`Space.taskStates`). Empty or absent where it has none. */
  order?: readonly string[] | null;
}

/** The space's task states, normalised and ordered; `offered` without the retired ones. */
export function orderTaskStates(input: TaskStateOrderInput): { states: TaskStateRow[]; offered: TaskStateRow[] } {
  const order = input.order ?? [];
  const at = (row: TaskStateRow) => {
    const i = order.indexOf(row.id);
    return i === -1 ? Number.POSITIVE_INFINITY : i;
  };
  const rank = (row: TaskStateRow) => TASK_STATE_SEMANTICS.indexOf(row.semantic);
  const states = input.states
    .filter((stored) => stored && typeof stored.id === 'string')
    .map(taskStateRow)
    .sort((a, b) => {
      if (at(a) !== at(b)) return at(a) < at(b) ? -1 : 1;
      return rank(a) - rank(b) || bySlugThenId(a, b);
    });
  return { states, offered: states.filter((state) => !state.retired) };
}

export interface InvolvementKindOrderInput {
  /** The space's `InvolvementType` records. */
  kinds: readonly StoredInvolvementKind[];
}

/** The space's kinds of involvement, normalised and ordered; `offered` without the retired ones. */
export function orderInvolvementKinds(input: InvolvementKindOrderInput): {
  kinds: InvolvementKindRow[];
  offered: InvolvementKindRow[];
} {
  const rank = (row: InvolvementKindRow) => INVOLVEMENT_SEMANTICS.indexOf(row.semantic);
  const kinds = input.kinds
    .filter((stored) => stored && typeof stored.id === 'string')
    .map(involvementKindRow)
    .filter((kind) => kind.slug)
    .sort((a, b) => rank(a) - rank(b) || bySlugThenId(a, b));
  return { kinds, offered: kinds.filter((kind) => !kind.retired) };
}
