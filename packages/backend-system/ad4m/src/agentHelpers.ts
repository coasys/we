import { Ad4mClient, Link, LinkExpression, Literal } from '@coasys/ad4m';
import type { AgentProfileSummary, PublishProfileFields, UploadFile } from '@we/backend-shared';

export { isProfileEmpty } from '@we/backend-shared';
export type { AgentProfileSummary, PublishProfileFields } from '@we/backend-shared';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { sharedInFlight } from './inFlight';

export const WE_PROFILE_SOURCE = 'we://profile';
/**
 * How an agent says what kind of agent it is: `<its did> ad4m://agent_kind <kind>` in its public
 * perspective, `ad4m://bot` for a bot. AD4M's own words (`AGENT_KIND`, `AGENT_KIND_BOT` in the SDK),
 * the same in every app, written by the agent alone.
 */
export const AGENT_KIND = 'ad4m://agent_kind';
export const AGENT_KIND_BOT = 'ad4m://bot';
export const WE_LOCATION_SOURCE = 'we://location';
/**
 * Where the ADAM Launcher puts a profile: links whose source is the agent's own DID. It shares no
 * predicate with either of the other two formats — see the launcher fallback in {@link getProfile}.
 */
export const LAUNCHER_PROFILE_SOURCE = 'ad4m://profile';

/**
 * Unwrap a literal target into the string it stands for.
 *
 * Three shapes reach this, because three different apps have written a name into an agent's public
 * perspective and none of them agreed:
 *
 * - `literal:string:James` — what `Literal.from(value).toUrl()` produces, and what WE itself writes.
 * - `literal:json:{"author":…,"data":"James","proof":…}` — what `expression.create(value, 'literal')`
 *   produces, which is what Flux's profile writer calls. The executor signs the content and encodes
 *   the whole **signed-expression envelope** as the literal (see `expression_create` in
 *   rust-executor's `languages/mod.rs`), so the decoded value is an object with the real value on
 *   `data`. Flux's own reader unwraps it; this one did not, and `String(envelope)` is the string
 *   `"[object Object]"` — which is what every Flux-origin peer was called throughout WE.
 * - `literal://string:James` — the pre-0.9 spelling. `Literal.fromUrl` refuses it outright, so it
 *   fell to the catch and was displayed as the raw URL.
 *
 * Never returns a non-string, whatever it is handed: this is the sole gate between a peer's
 * published bytes and every byline, avatar label and member row in the app, and the failure mode of
 * letting an object through is not an error anybody sees — it is a person rendered as
 * `[object Object]` and no clue where it came from.
 */
function parseLiteralTarget(target: string): string {
  if (!target.startsWith('literal:')) return target;

  // `literal://` is rejected by `Literal.fromUrl`, and the payload after the slashes is otherwise
  // identical — so normalise rather than lose it.
  const url = target.startsWith('literal://') ? `literal:${target.slice('literal://'.length)}` : target;

  try {
    return stringifyLiteralValue(Literal.fromUrl(url).get(), target);
  } catch {
    return target;
  }
}

/**
 * A decoded literal as display text, unwrapping a signed-expression envelope if that is what it is.
 *
 * The envelope check is `data` plus one of the signing fields rather than `data` alone: a profile
 * field could legitimately be an object with a `data` key, and taking `.data` off that would be a
 * different silent corruption in place of the one this fixes. `data` may itself be any JSON value,
 * so it recurses once — an envelope inside an envelope is not a shape anything writes, and the
 * recursion is bounded by unwrapping only when the envelope test passes.
 */
function stringifyLiteralValue(value: unknown, fallback: string): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  if (typeof value === 'object') {
    const envelope = value as { data?: unknown; author?: unknown; proof?: unknown; timestamp?: unknown };
    const signed = 'author' in envelope || 'proof' in envelope || 'timestamp' in envelope;
    if ('data' in envelope && signed) return stringifyLiteralValue(envelope.data, fallback);
    // An object that is not an envelope has no sensible display form. The raw target at least says
    // where to look; `[object Object]` says nothing at all.
    return fallback;
  }

  return fallback;
}

/*
  How much of a peer's profile this client will hold.

  ## Why there is a cap at all

  Every field below is written by whoever the profile belongs to, published to a public perspective,
  and read here with no ceiling. That is the whole shape of the problem: a peer chooses the number
  of bytes this client stores and then renders — into every byline, every member row, every avatar,
  every mention candidate, on every screen where they appear — and does so without needing to be in
  a space, since a profile is fetched by DID from a public perspective.

  A megabyte "handle" is not a clever attack, which is why it kept being nobody's job to stop. It is
  a peer making a member list unusable for everybody in a community, and it costs them one string.

  The numbers are generous rather than tight: they exist to bound the damage, not to enforce a style
  guide, and a limit that real profiles bump into would be a bug of its own. Truncated rather than
  refused — a name cut short still identifies somebody, where a blank one does not, and refusing
  would hand a peer a way to make themselves invisible instead of merely loud.
*/
const MAX_NAME_CHARS = 120;
const MAX_BIO_CHARS = 4000;
/**
 * An image is a data URI held in memory and put in an `<img src>`. Base64 is 4 chars per 3 bytes,
 * so this is roughly 3 MB of picture — far past anything the app's own upload path produces (it
 * compresses) and far short of what makes a member list fall over.
 */
const MAX_IMAGE_CHARS = 4_000_000;

/** `value`, cut to `max` characters. See the caps above for why this exists. */
function capped(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

async function resolveExpressionToDataUri(url: string, client: Ad4mClient): Promise<string | undefined> {
  try {
    const res = await client.expression.get(url);
    if (!res?.data) return undefined;
    const { data_base64, file_type } = JSON.parse(res.data) as { data_base64?: string; file_type?: string };
    if (!data_base64) return undefined;
    // data_base64 may be a full data URI (WE format) or raw base64 (Flux format)
    const uri = data_base64.startsWith('data:') ? data_base64 : `data:${file_type};base64,${data_base64}`;
    // Dropped rather than truncated, unlike the text fields: half a data URI is a broken image, and
    // an absent picture is a better rendering of an oversized one than a broken-image glyph.
    if (uri.length > MAX_IMAGE_CHARS) {
      console.warn(`ad4m: profile image at ${url} is too large to display (${uri.length} chars)`);
      return undefined;
    }
    return uri;
  } catch (cause) {
    // Best-effort by design — a peer's avatar expression can be unfetched, offline, or malformed,
    // and a missing picture must not fail the profile it decorates. Logged (unlike before) because
    // a *broken* avatar was otherwise indistinguishable from an absent one.
    console.warn('ad4m: could not resolve expression to data URI', url, cause);
    return undefined;
  }
}

/**
 * Fetch and parse an agent's profile from their public AD4M perspective.
 *
 * Three formats, tried in order, because an AD4M agent is not created by WE. Somebody who reaches
 * WE Web through @coasys/connect, or with an account on a host, brought an identity made somewhere
 * else — the ADAM Launcher, Flux, a
 * hosted node — and whatever named them there is the only name they have. Reading one format meant
 * every such peer arrived nameless, and WE never asks for a name from an agent that already exists
 * (see `SessionStore.initialise`: an existing agent goes straight to `login`, skipping the setup
 * screen that collects one), so nameless is where they stayed.
 *
 * Order is precedence: WE's own format wins where it exists, since it is the one WE writes and so
 * the one the person edited most recently.
 */
export async function getProfile(did: string, backendClient: unknown): Promise<AgentProfileSummary> {
  const client = backendClient as Ad4mClient;
  const cleanedDid = did.replace('did://', '');
  const result: AgentProfileSummary = { did: cleanedDid, firstName: '', lastName: '', handle: '', bio: '' };

  try {
    const agentPerspective = await client.agent.byDID(cleanedDid);
    if (!agentPerspective?.perspective?.links) return result;
    const links = agentPerspective.perspective.links;

    // What kind of agent it says it is: a link from its own DID, in any of the formats below.
    if (
      links.some(
        (l) => l.data.source === cleanedDid && l.data.predicate === AGENT_KIND && l.data.target === AGENT_KIND_BOT,
      )
    )
      result.kind = 'bot';

    // Parse WE format (we://profile source)
    const weLinks = links.filter((l) => l.data.source === WE_PROFILE_SOURCE);
    for (const link of weLinks) {
      const val = parseLiteralTarget(link.data.target);
      switch (link.data.predicate) {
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
          result.avatar = await resolveExpressionToDataUri(link.data.target, client);
          break;
        case 'we://cover_image':
          result.coverImage = await resolveExpressionToDataUri(link.data.target, client);
          break;
      }
    }

    // Fallback: Flux/SIOC format (flux://profile source)
    if (!result.firstName && !result.lastName && !result.handle) {
      const fluxLinks = links.filter((l) => l.data.source === 'flux://profile');
      for (const link of fluxLinks) {
        const val = parseLiteralTarget(link.data.target);
        switch (link.data.predicate) {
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
            if (!result.avatar) result.avatar = await resolveExpressionToDataUri(link.data.target, client);
            break;
        }
      }
    }

    // Fallback: ADAM Launcher format.
    //
    // It matches neither of the above on either axis. Its source is the agent's own DID (the code
    // that writes it passes `source: agentStatus.did`, though `ad4m://profile` is declared beside
    // the predicates and may be what a future version uses, so both are accepted), and its name
    // predicates are `has_firstname`/`has_lastname` — not the `has_given_name`/`has_family_name`
    // that Flux uses. Two near-misses in one format, which is why a launcher-created agent read as
    // a completely blank profile rather than a partially-parsed one.
    if (!result.firstName && !result.lastName && !result.handle) {
      const launcherLinks = links.filter(
        (l) => l.data.source === cleanedDid || l.data.source === LAUNCHER_PROFILE_SOURCE,
      );
      for (const link of launcherLinks) {
        const val = parseLiteralTarget(link.data.target);
        switch (link.data.predicate) {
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

    // Parse location (we://location source)
    const locLinks = links.filter((l) => l.data.source === WE_LOCATION_SOURCE);
    const latLink = locLinks.find((l) => l.data.predicate === 'we://latitude');
    const lngLink = locLinks.find((l) => l.data.predicate === 'we://longitude');
    if (latLink && lngLink) {
      const lat = Number(parseLiteralTarget(latLink.data.target));
      const lng = Number(parseLiteralTarget(lngLink.data.target));
      if (!isNaN(lat) && !isNaN(lng)) {
        const cityLink = locLinks.find((l) => l.data.predicate === 'we://city');
        const countryLink = locLinks.find((l) => l.data.predicate === 'we://country');
        result.location = {
          latitude: lat,
          longitude: lng,
          city: cityLink ? capped(parseLiteralTarget(cityLink.data.target), MAX_NAME_CHARS) : undefined,
          country: countryLink ? capped(parseLiteralTarget(countryLink.data.target), MAX_NAME_CHARS) : undefined,
        };
      }
    }
  } catch (e) {
    console.warn(`getProfile: Failed to fetch profile for ${cleanedDid}`, e);
  }

  return result;
}

/**
 * Write a partial agent profile update to the agent's public AD4M perspective.
 *
 * Only keys that are *present* in `fields` are modified — absent keys are left unchanged.
 * This allows callers to update a single field (e.g. just firstName) without clobbering
 * existing avatar or location links.
 *
 * Pass `location: null` to remove all location links.
 * Omit `location` entirely to leave location unchanged.
 */
export async function publishProfileToPublicPerspective(
  fields: PublishProfileFields,
  backendClient: unknown,
): Promise<void> {
  const client = backendClient as Ad4mClient;
  const me = await client.agent.me();
  const existingLinks: LinkExpression[] = me.perspective?.links ?? [];

  const additions: Link[] = [];
  const removals: LinkExpression[] = [];

  // Text fields — only modify predicates whose keys are present in fields
  const textPairs: Array<[keyof PublishProfileFields & ('firstName' | 'lastName' | 'handle' | 'bio'), string]> = [
    ['firstName', 'we://first_name'],
    ['lastName', 'we://last_name'],
    ['handle', 'we://handle'],
    ['bio', 'we://bio'],
  ];

  for (const [key, predicate] of textPairs) {
    if (!(key in fields)) continue;
    removals.push(
      ...existingLinks.filter((l) => l.data.source === WE_PROFILE_SOURCE && l.data.predicate === predicate),
    );
    const value = fields[key];
    if (value) {
      additions.push(new Link({ source: WE_PROFILE_SOURCE, predicate, target: Literal.from(value).toUrl() }));
    }
  }

  // Avatar
  if ('avatarUrl' in fields) {
    removals.push(
      ...existingLinks.filter((l) => l.data.source === WE_PROFILE_SOURCE && l.data.predicate === 'we://profile_image'),
    );
    if (fields.avatarUrl) {
      additions.push(
        new Link({
          source: WE_PROFILE_SOURCE,
          predicate: 'we://profile_image',
          target: fields.avatarUrl,
        }),
      );
    }
  }

  // Cover image
  if ('coverImageUrl' in fields) {
    removals.push(
      ...existingLinks.filter((l) => l.data.source === WE_PROFILE_SOURCE && l.data.predicate === 'we://cover_image'),
    );
    if (fields.coverImageUrl) {
      additions.push(
        new Link({
          source: WE_PROFILE_SOURCE,
          predicate: 'we://cover_image',
          target: fields.coverImageUrl,
        }),
      );
    }
  }

  // Location — replaces all location links atomically when the key is present
  if ('location' in fields) {
    removals.push(...existingLinks.filter((l) => l.data.source === WE_LOCATION_SOURCE));
    const loc = fields.location;
    if (loc) {
      additions.push(
        new Link({
          source: WE_LOCATION_SOURCE,
          predicate: 'we://latitude',
          target: Literal.from(loc.latitude).toUrl(),
        }),
      );
      additions.push(
        new Link({
          source: WE_LOCATION_SOURCE,
          predicate: 'we://longitude',
          target: Literal.from(loc.longitude).toUrl(),
        }),
      );
      if (loc.city) {
        additions.push(
          new Link({
            source: WE_LOCATION_SOURCE,
            predicate: 'we://city',
            target: Literal.from(loc.city).toUrl(),
          }),
        );
      }
      if (loc.country) {
        additions.push(
          new Link({
            source: WE_LOCATION_SOURCE,
            predicate: 'we://country',
            target: Literal.from(loc.country).toUrl(),
          }),
        );
      }
    }
  }

  if (additions.length === 0 && removals.length === 0) return;
  await client.agent.mutatePublicPerspective({ additions, removals });
}

/**
 * Seed an AgentProfileSummary from a resolved AgentProfile model instance (own profile).
 * Used as a utility when model-based data needs to be converted to the summary format.
 */
export function summaryFromAgentProfile(
  did: string,
  profile: {
    firstName?: string;
    lastName?: string;
    handle?: string;
    bio?: string;
    avatar?: string;
    coverImage?: string;
    location?: { latitude?: number; longitude?: number; city?: string; country?: string } | null;
  },
): AgentProfileSummary {
  const summary: AgentProfileSummary = {
    did,
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    handle: profile.handle ?? '',
    bio: profile.bio ?? '',
    avatar: profile.avatar ?? undefined,
    coverImage: profile.coverImage ?? undefined,
  };
  if (profile.location?.latitude != null && profile.location?.longitude != null) {
    summary.location = {
      latitude: profile.location.latitude,
      longitude: profile.location.longitude,
      city: profile.location.city,
      country: profile.location.country,
    };
  }
  return summary;
}

// Re-export so callers only need to import from this module
export { FILE_STORAGE_LANGUAGE };

/**
 * Make sure the file-storage language is installed for this agent.
 *
 * It is not a bootstrap language: the executor only ships the language/agent/perspective/
 * neighbourhood languages, so on a freshly generated agent nothing has ever pulled the
 * file-storage bundle down. `expression.create` does NOT install on demand — it looks the
 * language up in the loaded-runtimes map and fails with `NotFound` — and `expression.get`
 * resolves to null for a missing expression or an unloaded language, and rejects only when the
 * lookup itself fails (`resolveExpressionToDataUri` treats both as no picture), so every avatar, cover image and file
 * block fails until something installs it. `languages.byAddress` is the install trigger
 * (executor-side it calls `language_by_ref`, which fetches + saves the bundle); Flux gets away
 * with never thinking about this because its `createProfile` calls `byAddress` first, which is
 * why running Flux once "fixes" WE. Once installed the bundle is on disk and reloaded at every
 * boot, so this is a one-time cost per agent — repeat calls short-circuit on the loaded check.
 */
export async function ensureFileStorageLanguage(backendClient: unknown): Promise<void> {
  const client = backendClient as Ad4mClient;
  // One install for callers in flight together: the deferred boot install and a first upload.
  await sharedInFlight(client, 'languages.byAddress:file-storage', () =>
    client.languages.byAddress(FILE_STORAGE_LANGUAGE),
  );
}

/**
 * Store a serialized file payload as an expression in the file-storage language and return its
 * expression URL. Thin adapter wrapper so the shell never touches the client directly.
 */
/** Store a file as a file-storage expression, in the shape that language reads. */
export async function createFileExpression(backendClient: unknown, file: UploadFile): Promise<string> {
  const client = backendClient as Ad4mClient;
  // The boot installs it only after the first screen, and `expression.create` does not install.
  await ensureFileStorageLanguage(client);
  const payload = { data_base64: file.base64, name: file.name, file_type: file.mimeType };
  return client.expression.create(JSON.stringify(payload), FILE_STORAGE_LANGUAGE);
}
