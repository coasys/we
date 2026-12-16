/**
 * The shape of `meta.requires` from template format 2: everything a template depends on is declared,
 * versioned, and required or optional, and a host compares that with what it provides before drawing
 * anything.
 *
 * ```jsonc
 * "requires": {
 *   "contracts":         { "navigation": "^0.5", "session": { "version": "^1", "depth": ["steps", "whole"] } },
 *   "optionalContracts": { "shell": "^0.7" },
 *   "functions":         { "calendar": "^0.2" },
 *   "modules":           { "call": "*" },
 *   "parts":             { "host.sidebar": "^1" },
 *   "catalogs":          { "core": "^1" },
 *   "recordTypes":       { "Sighting": "https://birds.example/#Sighting" }
 * }
 * ```
 *
 * Format 1 wrote the id lists as arrays with no versions. A format-1 template is read as format 2 with
 * every listed id at any version (`*`), which is what it said: {@link upgradeRequires}. Every reader of
 * `requires` goes through {@link normalizeRequires}, so it meets one shape whichever format it was given.
 *
 * A contract entry may say which **depths** it accepts the contract at: `whole` (a host part draws
 * it), `steps` (the host describes the flow as data and the template draws it) or `redraw` (fixed
 * members). WE offers `session` at all three (`docs/spec/host-contracts/session.md`); every other
 * contract only at `redraw`.
 */

/** The ways a host may meet a contract. See the module comment. */
export const CONTRACT_DEPTHS = ['whole', 'steps', 'redraw'] as const;
export type ContractDepth = (typeof CONTRACT_DEPTHS)[number];

/** One entry: a version range, or a range with the depths it is accepted at. */
export type RequireEntry = string | { version: string; depth?: ContractDepth[] };

/** The keys whose entries are versioned ids. */
export const VERSIONED_REQUIRE_KEYS = [
  'contracts',
  'optionalContracts',
  'functions',
  'modules',
  'optionalModules',
  'parts',
  'optionalParts',
  'catalogs',
] as const;
export type VersionedRequireKey = (typeof VERSIONED_REQUIRE_KEYS)[number];

/** The keys whose entries are names to IRIs: every record type, workflow and operation a template uses (`contracts/recordTypes.ts`). */
export const NAMED_REQUIRE_KEYS = ['recordTypes', 'workflows', 'operations'] as const;

/** Every key `requires` may hold. A host that meets another refuses the install rather than ignore it. */
export const REQUIRE_KEYS: readonly string[] = [...VERSIONED_REQUIRE_KEYS, ...NAMED_REQUIRE_KEYS];

export interface Requirement {
  /** The version range: `*`, `1.2.3`, `^1.2`, `~1.2`, `>=1.2`. */
  range: string;
  /** The depths accepted, where the entry says. */
  depth?: ContractDepth[];
}

export type NormalizedRequires = Record<VersionedRequireKey, Map<string, Requirement>>;

/** Read one versioned key: a format-1 list of ids, or a format-2 map. */
function readVersioned(value: unknown): Map<string, Requirement> {
  const out = new Map<string, Requirement>();
  if (Array.isArray(value)) {
    for (const id of value) if (typeof id === 'string') out.set(id, { range: '*' });
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') out.set(id, { range: entry });
    else if (entry && typeof entry === 'object' && typeof (entry as { version?: unknown }).version === 'string') {
      const { version, depth } = entry as { version: string; depth?: unknown };
      out.set(id, {
        range: version,
        ...(Array.isArray(depth) ? { depth: depth.filter((d): d is ContractDepth => isDepth(d)) } : {}),
      });
    }
  }
  return out;
}

const isDepth = (value: unknown): value is ContractDepth =>
  typeof value === 'string' && (CONTRACT_DEPTHS as readonly string[]).includes(value);

/** `meta.requires` of a template, in one shape whichever format wrote it. Absent keys are empty. */
export function normalizeRequires(schema: unknown): NormalizedRequires {
  const requires = (schema as { meta?: { requires?: Record<string, unknown> } } | null)?.meta?.requires ?? {};
  return Object.fromEntries(
    VERSIONED_REQUIRE_KEYS.map((key) => [key, readVersioned(requires[key])]),
  ) as NormalizedRequires;
}

/** Whether a template writes `meta.requires` at all. */
export function writesRequires(schema: unknown): boolean {
  return (schema as { meta?: { requires?: unknown } } | null)?.meta?.requires !== undefined;
}

/** Whether a template writes `meta.requires.contracts`, in either format. */
export function writesContracts(schema: unknown): boolean {
  return (schema as { meta?: { requires?: { contracts?: unknown } } } | null)?.meta?.requires?.contracts !== undefined;
}

/** A format-1 `requires` as format 2: every id list a map of id to `*`. Anything else is kept. */
export function upgradeRequires(requires: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...requires };
  for (const key of VERSIONED_REQUIRE_KEYS) {
    const value = requires[key];
    if (Array.isArray(value))
      out[key] = Object.fromEntries(value.filter((id): id is string => typeof id === 'string').map((id) => [id, '*']));
  }
  return out;
}

// ── Versions ──────────────────────────────────────────────────────────────────

/** `MAJOR.MINOR.PATCH`, missing parts as 0. Null for something that is not a version. */
export function parseVersion(version: string): [number, number, number] | null {
  const match = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

const compare = (a: [number, number, number], b: [number, number, number]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Whether `range` is one this format understands: `*`, a version, or one prefixed `^`, `~` or `>=`. */
export function isVersionRange(range: string): boolean {
  if (range.trim() === '*') return true;
  return parseVersion(range.trim().replace(/^(\^|~|>=)/, '')) !== null;
}

/**
 * Whether `version` satisfies `range`, by semver's rules for the forms this format allows: `^` keeps
 * the leftmost non-zero part (so `^0.5` accepts `0.5.x` and not `0.6`, since a `0.x` minor may break),
 * `~` keeps major and minor, `>=` is any version at least that.
 */
export function satisfies(version: string, range: string): boolean {
  const r = range.trim();
  if (r === '*') return true;
  const v = parseVersion(version);
  if (!v) return false;
  const op = /^(\^|~|>=)/.exec(r)?.[1] ?? '';
  const base = parseVersion(r.slice(op.length));
  if (!base) return false;
  if (compare(v, base) < 0) return false;
  if (op === '>=') return true;
  if (op === '') return compare(v, base) === 0;
  if (op === '~') return v[0] === base[0] && v[1] === base[1];
  // `^`
  if (base[0] > 0) return v[0] === base[0];
  if (base[1] > 0) return v[0] === 0 && v[1] === base[1];
  return v[0] === 0 && v[1] === 0 && v[2] === base[2];
}

/** The range a template writes for something at `version` today: `^MAJOR` from 1, `^0.MINOR` before. */
export function caretRange(version: string): string {
  const v = parseVersion(version);
  if (!v) return '*';
  return v[0] > 0 ? `^${v[0]}` : `^0.${v[1]}`;
}

// ── What a host provides, and the install check ──────────────────────────────

/** What a host provides, by kind, each id to its version. */
export interface HostProvides {
  contracts: ReadonlyMap<string, string>;
  functions: ReadonlyMap<string, string>;
  /** Modules this host has. A module with no version answers `0.0.0`. */
  modules: ReadonlyMap<string, string>;
  parts: ReadonlyMap<string, string>;
  catalogs: ReadonlyMap<string, string>;
  /** The depths it meets each contract at, where it meets one at more than `redraw`. */
  depths?: ReadonlyMap<string, readonly ContractDepth[]>;
}

const KIND_OF: Record<VersionedRequireKey, keyof Omit<HostProvides, 'depths'>> = {
  contracts: 'contracts',
  optionalContracts: 'contracts',
  functions: 'functions',
  modules: 'modules',
  optionalModules: 'modules',
  parts: 'parts',
  optionalParts: 'parts',
  catalogs: 'catalogs',
};

const NOUN: Record<keyof Omit<HostProvides, 'depths'>, string> = {
  contracts: 'contract',
  functions: 'function catalog',
  modules: 'module',
  parts: 'host part',
  catalogs: 'element catalog',
};

const OPTIONAL = new Set<VersionedRequireKey>(['optionalContracts', 'optionalModules', 'optionalParts']);

/**
 * Why a host cannot draw a template, from its `requires` and what the host provides — one sentence
 * each, empty when it can. A required entry the host lacks, or has at a version outside the range, is
 * a problem; an optional one is never a problem for being absent, only for being present at a version
 * the template cannot use. A key `requires` does not have is a problem too: a host never ignores a
 * dependency it does not understand.
 *
 * A contract a template accepts at certain depths is met where the host offers one of them; a host
 * that names no depth for a contract meets it at `redraw`.
 */
export function requiresProblems(schema: unknown, provides: HostProvides): string[] {
  const problems: string[] = [];
  const raw = (schema as { meta?: { requires?: Record<string, unknown> } } | null)?.meta?.requires;
  if (raw)
    for (const key of Object.keys(raw))
      if (!REQUIRE_KEYS.includes(key)) problems.push(`it needs "${key}", which this host does not know`);
  const normalized = normalizeRequires(schema);
  for (const key of VERSIONED_REQUIRE_KEYS) {
    const kind = KIND_OF[key];
    for (const [id, req] of normalized[key]) {
      const have = provides[kind].get(id);
      if (have === undefined) {
        if (!OPTIONAL.has(key)) problems.push(`it needs the ${NOUN[kind]} "${id}", which this host does not provide`);
        continue;
      }
      if (!satisfies(have, req.range))
        problems.push(`it needs the ${NOUN[kind]} "${id}" at ${req.range}; this host provides ${have}`);
      if (req.depth?.length && kind === 'contracts') {
        const offered = provides.depths?.get(id) ?? ['redraw'];
        if (!req.depth.some((d) => offered.includes(d)))
          problems.push(
            `it accepts "${id}" at ${req.depth.join(' or ')}; this host meets it at ${offered.join(' or ')}`,
          );
      }
    }
  }
  return problems;
}

/**
 * `requires` with `id` listed under `key` at `range`, in format 2: a format-1 list under that key is
 * converted to a map first, and an id already there keeps the range it has. Returns a new object.
 */
export function withRequirement(
  requires: Record<string, unknown> | undefined,
  key: VersionedRequireKey,
  id: string,
  range = '*',
): Record<string, unknown> {
  const upgraded = upgradeRequires(requires ?? {});
  const current = (upgraded[key] as Record<string, RequireEntry> | undefined) ?? {};
  return id in current ? upgraded : { ...upgraded, [key]: { ...current, [id]: range } };
}
