/**
 * The agent half of the backend over the home scope: who I am (`ASK /ME`), every agent's public
 * profile (`ASK /PROFILE(AGENT="did")`, `EMIT PROFILE(ENTRY…)`) and files (`RESOLVE PUT/GET`).
 *
 * The profile is a set of `ENTRY(SOURCE, KEY, VALUE)` statements — on AD4M the agent's public
 * perspective links, one ENTRY per link. The vocabulary inside (the `we://profile` source, the Flux
 * and launcher fallbacks, `literal:` values) is WE's, and is read and written here exactly as the
 * AD4M backend's `agentHelpers` does, so a profile written by either backend reads the same in
 * both.
 */
import {
  get,
  isRefusal,
  matchList,
  receiptIds,
  refusalKind,
  refusalMessage,
  type Scope,
  t,
  type Tree,
} from '@ad4m-spec/core';
import type {
  AgentProfileSummary,
  AgentSessionPort,
  ProfileDirectoryPort,
  PublishProfileFields,
  UploadFile,
} from '@we/backend-shared';

export const WE_PROFILE_SOURCE = 'we://profile';
export const WE_LOCATION_SOURCE = 'we://location';
const AGENT_KIND = 'ad4m://agent_kind';
const AGENT_KIND_BOT = 'ad4m://bot';
const LAUNCHER_PROFILE_SOURCE = 'ad4m://profile';

const MAX_NAME_CHARS = 120;
const MAX_BIO_CHARS = 4000;
const MAX_IMAGE_CHARS = 4_000_000;

const capped = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);

/** One profile statement. */
export interface ProfileEntry {
  source: string;
  key: string;
  value: string;
}

// ---- literal: values (the encoding AD4M's `Literal` uses; no SDK import here) ----

const encodeRfc3986 = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `Literal.from(v).toUrl()`. */
export function literalUrl(value: string | number | boolean): string {
  return `literal:${typeof value}:${encodeRfc3986(String(value))}`;
}

function stringifyLiteralValue(value: unknown, fallback: string): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    const envelope = value as { data?: unknown; author?: unknown; proof?: unknown; timestamp?: unknown };
    const signed = 'author' in envelope || 'proof' in envelope || 'timestamp' in envelope;
    if ('data' in envelope && signed) return stringifyLiteralValue(envelope.data, fallback);
  }
  return fallback;
}

/** A `literal:` target as the text it holds; anything else verbatim (as `agentHelpers`). */
export function parseLiteralTarget(target: string): string {
  if (!target.startsWith('literal:')) return target;
  const body = target.startsWith('literal://') ? target.slice('literal://'.length) : target.slice('literal:'.length);
  try {
    if (body.startsWith('string:')) return decodeURIComponent(body.slice(7));
    if (body.startsWith('number:')) return stringifyLiteralValue(parseFloat(body.slice(7)), target);
    if (body.startsWith('boolean:')) return decodeURIComponent(body.slice(8));
    if (body.startsWith('json:')) return stringifyLiteralValue(JSON.parse(decodeURIComponent(body.slice(5))), target);
  } catch {
    return target;
  }
  return target;
}

// ---- reading ----

const PROFILE_PATTERN = (did: string) => `/PROFILE(AGENT=${JSON.stringify(did)},(<e:ENTRY>|.)*)`;

/** `ASK /PROFILE(AGENT="did")` → its entries; undefined when the home knows no such agent. */
export async function profileEntries(home: Scope, did: string): Promise<ProfileEntry[] | undefined> {
  const answer = await home.send(t('ASK', undefined, t('PATTERN', PROFILE_PATTERN(did))));
  if (isRefusal(answer)) throw new Error(`profile ${did}: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
  const match = matchList(answer)[0];
  if (!match) return undefined;
  const out: ProfileEntry[] = [];
  for (const cap of match.children ?? []) {
    if (cap.symbol !== 'e') continue;
    for (const e of cap.children ?? []) {
      const source = get(e, 'SOURCE');
      const key = get(e, 'KEY');
      const value = get(e, 'VALUE');
      if (typeof source === 'string' && typeof key === 'string' && typeof value === 'string') {
        out.push({ source, key, value });
      }
    }
  }
  return out;
}

/** `RESOLVE GET <address>` → a file's data URI, as `resolveExpressionToDataUri`. */
export async function resolveFileDataUri(home: Scope, address: string): Promise<string | undefined> {
  try {
    const answer = await home.send(t('RESOLVE', undefined, t('GET', address)));
    if (isRefusal(answer)) return undefined;
    const text = answer.symbol === 'JSON' ? String(answer.value ?? '') : JSON.stringify(answer);
    const { data_base64, file_type } = JSON.parse(text) as { data_base64?: string; file_type?: string };
    if (!data_base64) return undefined;
    const uri = data_base64.startsWith('data:') ? data_base64 : `data:${file_type};base64,${data_base64}`;
    return uri.length > MAX_IMAGE_CHARS ? undefined : uri;
  } catch {
    return undefined;
  }
}

/** The entries as WE's profile summary — the same reading as `agentHelpers.getProfile`. */
export async function summaryOf(
  home: Scope,
  did: string,
  entries: readonly ProfileEntry[],
): Promise<AgentProfileSummary> {
  const result: AgentProfileSummary = { did, firstName: '', lastName: '', handle: '', bio: '' };
  if (entries.some((e) => e.source === did && e.key === AGENT_KIND && e.value === AGENT_KIND_BOT)) result.kind = 'bot';
  for (const e of entries.filter((x) => x.source === WE_PROFILE_SOURCE)) {
    const val = parseLiteralTarget(e.value);
    switch (e.key) {
      case 'we://first_name':
        result.firstName = capped(val, MAX_NAME_CHARS);
        break;
      case 'we://last_name':
        result.lastName = capped(val, MAX_NAME_CHARS);
        break;
      case 'we://handle':
        result.handle = capped(val, MAX_NAME_CHARS);
        break;
      case 'we://bio':
        result.bio = capped(val, MAX_BIO_CHARS);
        break;
      case 'we://profile_image':
        result.avatar = await resolveFileDataUri(home, e.value);
        break;
      case 'we://cover_image':
        result.coverImage = await resolveFileDataUri(home, e.value);
        break;
    }
  }
  if (!result.firstName && !result.lastName && !result.handle) {
    for (const e of entries.filter((x) => x.source === 'flux://profile')) {
      const val = parseLiteralTarget(e.value);
      switch (e.key) {
        case 'sioc://has_given_name':
          result.firstName = capped(val, MAX_NAME_CHARS);
          break;
        case 'sioc://has_family_name':
          result.lastName = capped(val, MAX_NAME_CHARS);
          break;
        case 'sioc://has_username':
          result.handle = capped(val, MAX_NAME_CHARS);
          break;
        case 'sioc://has_bio':
          result.bio = capped(val, MAX_BIO_CHARS);
          break;
        case 'sioc://has_profile_image':
          if (!result.avatar) result.avatar = await resolveFileDataUri(home, e.value);
          break;
      }
    }
  }
  if (!result.firstName && !result.lastName && !result.handle) {
    for (const e of entries.filter((x) => x.source === did || x.source === LAUNCHER_PROFILE_SOURCE)) {
      const val = parseLiteralTarget(e.value);
      switch (e.key) {
        case 'sioc://has_firstname':
          result.firstName = capped(val, MAX_NAME_CHARS);
          break;
        case 'sioc://has_lastname':
          result.lastName = capped(val, MAX_NAME_CHARS);
          break;
        case 'sioc://has_username':
          result.handle = capped(val, MAX_NAME_CHARS);
          break;
      }
    }
  }
  const loc = entries.filter((e) => e.source === WE_LOCATION_SOURCE);
  const lat = loc.find((e) => e.key === 'we://latitude');
  const lng = loc.find((e) => e.key === 'we://longitude');
  if (lat && lng) {
    const latitude = Number(parseLiteralTarget(lat.value));
    const longitude = Number(parseLiteralTarget(lng.value));
    if (!isNaN(latitude) && !isNaN(longitude)) {
      const city = loc.find((e) => e.key === 'we://city');
      const country = loc.find((e) => e.key === 'we://country');
      result.location = {
        latitude,
        longitude,
        city: city ? capped(parseLiteralTarget(city.value), MAX_NAME_CHARS) : undefined,
        country: country ? capped(parseLiteralTarget(country.value), MAX_NAME_CHARS) : undefined,
      };
    }
  }
  return result;
}

// ---- writing ----

/**
 * The entries after a partial update — `publishProfileToPublicPerspective`'s rule: only keys
 * present in `fields` change; an empty value removes. Returns undefined when nothing changes.
 */
export function updatedEntries(
  existing: readonly ProfileEntry[],
  fields: PublishProfileFields,
): ProfileEntry[] | undefined {
  let next = [...existing];
  let changed = false;
  const drop = (pred: (e: ProfileEntry) => boolean) => {
    const before = next.length;
    next = next.filter((e) => !pred(e));
    if (next.length !== before) changed = true;
  };
  const add = (e: ProfileEntry) => {
    next.push(e);
    changed = true;
  };
  const text: [keyof PublishProfileFields, string][] = [
    ['firstName', 'we://first_name'],
    ['lastName', 'we://last_name'],
    ['handle', 'we://handle'],
    ['bio', 'we://bio'],
  ];
  for (const [field, key] of text) {
    if (!(field in fields)) continue;
    drop((e) => e.source === WE_PROFILE_SOURCE && e.key === key);
    const value = fields[field] as string | undefined;
    if (value) add({ source: WE_PROFILE_SOURCE, key, value: literalUrl(value) });
  }
  const images: [keyof PublishProfileFields, string][] = [
    ['avatarUrl', 'we://profile_image'],
    ['coverImageUrl', 'we://cover_image'],
  ];
  for (const [field, key] of images) {
    if (!(field in fields)) continue;
    drop((e) => e.source === WE_PROFILE_SOURCE && e.key === key);
    const value = fields[field] as string | undefined;
    if (value) add({ source: WE_PROFILE_SOURCE, key, value });
  }
  if ('location' in fields) {
    drop((e) => e.source === WE_LOCATION_SOURCE);
    const l = fields.location;
    if (l) {
      add({ source: WE_LOCATION_SOURCE, key: 'we://latitude', value: literalUrl(l.latitude) });
      add({ source: WE_LOCATION_SOURCE, key: 'we://longitude', value: literalUrl(l.longitude) });
      if (l.city) add({ source: WE_LOCATION_SOURCE, key: 'we://city', value: literalUrl(l.city) });
      if (l.country) add({ source: WE_LOCATION_SOURCE, key: 'we://country', value: literalUrl(l.country) });
    }
  }
  return changed ? next : undefined;
}

const entryTree = (e: ProfileEntry): Tree =>
  t('ENTRY', undefined, t('SOURCE', e.source), t('KEY', e.key), t('VALUE', e.value));

// ---- the ports ----

/** `ASK /ME(<a:AGENT>)` → the agent's DID. */
export async function meOf(home: Scope): Promise<string> {
  const answer = await home.send(t('ASK', undefined, t('PATTERN', '/ME(<a:AGENT>)')));
  if (isRefusal(answer)) throw new Error(`/ME: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
  const match = matchList(answer)[0];
  const cap = match?.children?.find((c) => c.symbol === 'a');
  const did = cap ? get(cap, 'AGENT') : undefined;
  if (typeof did !== 'string') throw new Error('/ME answered no AGENT');
  return did;
}

/**
 * The session over the home. A home the host handed in is an unlocked session; signing up and in
 * stay with the host (spec §4.4) — the connector (ad4m-connect) did them before this port existed.
 */
export function createScopeAgentSession(home: Scope): AgentSessionPort {
  return {
    status: () => Promise.resolve({ hasAgent: true, unlocked: true }),
    signUp: () =>
      Promise.reject(new Error('signUp: the scope backend has no credential signal; the host signs up (ad4m-connect)')),
    signIn: () =>
      Promise.reject(new Error('signIn: the scope backend has no credential signal; the host signs in (ad4m-connect)')),
    signOut: () => Promise.resolve(false),
    async me() {
      const did = await meOf(home);
      return { id: did, did };
    },
  };
}

export interface ScopeProfileOptions {
  /** The language (`RESOLVE PUT` KIND) files are stored in. Default `mem` (memory-scope's). */
  fileLanguage?: string;
}

/** `RESOLVE PUT(KIND, VALUE(JSON payload))` → the file's address. */
export async function storeFile(home: Scope, kind: string, payload: object): Promise<string> {
  const answer = await home.send(
    t(
      'RESOLVE',
      undefined,
      t('PUT', undefined, t('KIND', kind), t('VALUE', undefined, t('JSON', JSON.stringify(payload)))),
    ),
  );
  if (isRefusal(answer)) throw new Error(`file store: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
  const id = receiptIds(answer)[0];
  if (!id) throw new Error('file store: no address in the receipt');
  return id;
}

/** `RESOLVE GET` → the stored file payload, or null. */
export async function fetchFile(
  home: Scope,
  address: string,
): Promise<{ file_type: string; data_base64: string } | null> {
  const answer = await home.send(t('RESOLVE', undefined, t('GET', address)));
  if (isRefusal(answer)) return null;
  const text = answer.symbol === 'JSON' ? String(answer.value ?? '') : JSON.stringify(answer);
  try {
    const parsed = JSON.parse(text) as { file_type?: string; data_base64?: string };
    return parsed.data_base64 ? { file_type: parsed.file_type ?? '', data_base64: parsed.data_base64 } : null;
  } catch {
    return null;
  }
}

export function createScopeProfileDirectory(home: Scope, opts: ScopeProfileOptions = {}): ProfileDirectoryPort {
  const kind = opts.fileLanguage ?? 'mem';
  return {
    async get(id) {
      const did = id.replace('did://', '');
      try {
        const entries = await profileEntries(home, did);
        return await summaryOf(home, did, entries ?? []);
      } catch {
        return { did, firstName: '', lastName: '', handle: '', bio: '' };
      }
    },
    async publish(fields) {
      const me = await meOf(home);
      const next = updatedEntries((await profileEntries(home, me)) ?? [], fields);
      if (!next) return;
      const answer = await home.send(t('EMIT', undefined, t('PROFILE', undefined, ...next.map(entryTree))));
      if (isRefusal(answer)) throw new Error(`profile publish: ${refusalKind(answer)} ${refusalMessage(answer) ?? ''}`);
    },
    uploadFile(file: UploadFile) {
      return storeFile(home, kind, { data_base64: file.base64, name: file.name, file_type: file.mimeType });
    },
  };
}
