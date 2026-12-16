/**
 * ProfileStore — the profile cache: the current user's own profile and every peer profile the
 * app has fetched (members, authors, call participants).
 *
 * Profiles are published to and read from each agent's public dataset; this store caches them
 * and owns the own-profile write path (text fields, images, location). Identity itself (`me`,
 * the DID) belongs to SessionStore — this store is about the human-facing profile data.
 */
import { type AgentProfileSummary, displayName, isProfileEmpty, type PublishProfileFields } from '@we/backend-shared';
import { saveFile } from '@we/design-utils';
import { compressImageToFileData, dataURIToFileData, shrinkDataUri } from '@we/entities';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { Credential } from '../credential';
import { distinctSignal } from '../distinctSignal';
import type { FirstScreen } from '../firstScreen';
import { createKeyedSignals } from '../keyedSignals';
import { profileAsPerson } from '../personProfile';
import type { PlatformPort } from '../platform/port';
import type { ModuleHostServices } from '../registries/moduleHostServices';
import type { Toasts } from '../toasts';
import { uploadOf } from '../uploadOf';
import type { AccountStore } from './AccountStore';
import type { ModelAdminStore } from './ModelAdminStore';
import type { SessionStore } from './SessionStore';

export interface ProfileStore {
  // State
  /**
   * Everybody whose profile has been fetched (own + peers), as `identity.profiles` lists them: one
   * entry per DID the host knows, each answered with the profile of the person that DID speaks for. A
   * record names the device that signed it as its author, so a person who writes from two computers
   * is listed under each device's DID and under their own, with the same profile: looking an author
   * up by DID finds the person whichever device wrote it. No entry names a device or lists one.
   */
  profiles: Accessor<AgentProfileSummary[]>;
  /**
   * One agent's profile, as a read that depends on **that agent only**.
   *
   * `profiles()` is an array memo, rebuilt whenever anything lands in the cache, so a caller who
   * scans it for one DID depends on every other DID as well. That is correct for a list of people
   * and wrong for a row about one: `$agent` runs an effect per row, and a transcript panel is
   * hundreds of them, so one peer resolving re-ran every row in the app and rescanned the whole
   * cache in each. Reading this instead tracks a single key, so a profile landing wakes the rows
   * that are about that agent and nobody else.
   *
   * Carries the same assembled `name` as `profiles()` — one decoration point, as below.
   */
  profileFor: (did: string) => AgentProfileSummary | undefined;
  /**
   * The person a DID speaks for: for a device key that a person's key log lists, that person's id;
   * for anything else, the DID itself. Reactive per DID, and asks the backend the first
   * time a key is read. `profileFor` already answers an author as their person (with `device` kept),
   * so this is for code that groups or compares authors without drawing them.
   */
  personOf: (did: string) => string;
  /**
   * Every DID this host knows to speak for `person`: the person's own and each device key resolved
   * to them so far. Reactive, so a list built from it grows as authors are resolved.
   */
  didsOf: (person: string) => string[];
  /** The current user's own profile, derived from the cache. */
  ownProfile: Accessor<AgentProfileSummary | undefined>;
  /**
   * The own profile has been asked for and answered — the fetch resolved, failed, or was already
   * satisfied by the cache.
   *
   * The same reason `datasetStore.datasetsLoaded` and `accountStore.accountsLoaded` exist: an empty
   * profile is indistinguishable from an unfetched one, so anything that asks "has this person set
   * a name?" reads every boot frame as "no". Without it {@link needsName} would put a modal in
   * front of every user on every launch and take it away again a moment later.
   */
  ownProfileLoaded: Accessor<boolean>;
  /**
   * This agent has no name of any kind and has not waved the question away yet — settled, not
   * merely unanswered. What the name prompt mounts on.
   */
  needsName: Accessor<boolean>;

  /** A picture chosen before an agent exists, held for upload once one does. */
  pendingAvatar: Accessor<string>;

  // Actions
  /**
   * Hold a picture chosen on the setup screen. It cannot be uploaded yet — that needs a running,
   * unlocked agent, and at setup time there isn't one — so it is kept as a data URI for preview
   * and written through once {@link completeAccountSetup} has created the agent.
   */
  setPendingAvatar: (file: File) => Promise<void>;
  /**
   * Set the name from the prompt and stop asking.
   *
   * Its own action rather than `updateOwnProfile` from the schema, because dismissal has to happen
   * whether or not the publish succeeds: a write that fails leaves the profile empty, so a prompt
   * gated purely on emptiness would reappear immediately and there would be no way past it.
   */
  saveNameFromPrompt: (name: string) => Promise<void>;
  /**
   * Stop asking for a name until the next launch.
   *
   * Deliberately not persisted. A nudge that can be dismissed forever is one somebody dismisses on
   * the first launch and never sees again — and a nameless agent degrades every *other* member's
   * experience, not just their own. It stops for good the moment they set a name, which is the only
   * exit worth making permanent.
   */
  dismissNamePrompt: () => void;
  /**
   * The whole of first-run setup, in the order the constraints allow: create the agent, then
   * publish the name and picture collected before it existed, then let the app appear.
   *
   * One action rather than a chain in the schema because the ordering is load-bearing and the
   * failure handling is not uniform — a failed agent creation must keep the user on the setup
   * screen to retry, while a failed profile publish must not, since by then the account is real
   * and blocking someone out of a working account over a label would be worse than a toast.
   *
   * Takes the name and not the password: that is read from the host's own field (`CredentialField`,
   * purpose `new`), and when it is missing or the two entries differ, the field is asked to say so
   * and nothing is created.
   */
  completeAccountSetup: (name: string) => Promise<void>;
  fetchProfile: (did: string) => Promise<void>;
  /** Partial by design — the body writes only the keys present, and callers pass one at a time. */
  updateOwnProfile: (
    fields: Partial<Pick<AgentProfileSummary, 'firstName' | 'lastName' | 'handle' | 'bio'>>,
  ) => Promise<void>;
  /** Set a profile image to the one chosen, or remove it with null, leaving the field empty. */
  setOwnProfileImage: (field: 'avatar' | 'coverImage', image: File | null) => Promise<void>;
  updateOwnLocation: (update: {
    latitude?: number;
    longitude?: number;
    city?: string;
    country?: string;
    countryCode?: string;
  }) => Promise<void>;
}

/**
 * Whether two profiles read the same, field by field. A fetch and an edit hand back new objects for
 * an agent whose profile did not change, and those must not wake anything that reads that agent.
 */
function sameProfile(a: AgentProfileSummary | undefined, b: AgentProfileSummary | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a) as (keyof AgentProfileSummary)[];
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => {
    const [x, y] = [a[key], b[key]];
    if (Object.is(x, y)) return true;
    return typeof x === 'object' && typeof y === 'object' && JSON.stringify(x) === JSON.stringify(y);
  });
}

/**
 * How long a key nobody listed is left alone before a read asks the person port about it again.
 * The port keeps its own miss TTL towards the backend; this is only what stops every read of an
 * unlisted author from asking the port.
 */
const PERSON_MISS_RETRY_MS = 60_000;

/** What the profile store reads of the model-admin store: whether a first run asks about AI next. */
export interface ProfileStoreDeps {
  reactivity: ReactivityPort;
  /** The host's first-screen gate: somebody else's profile waits for it. */
  firstScreen: Pick<FirstScreen, 'open' | 'whenOpen'>;
  /** The host's password field state, which first-run setup submits — see `shared/credential.ts`. */
  credential: Pick<Credential, 'confirmed' | 'touch' | 'read'>;
  /** What a failed write says, and where a module's `notify` lands. */
  toasts: Toasts;
  sessionStore: Pick<
    SessionStore,
    'me' | 'ownDids' | 'backendPorts' | 'bootState' | 'createAgent' | 'finishSetup' | 'creditGate' | 'creditRefusal'
  >;
  modelAdminStore: Pick<ModelAdminStore, 'openAiStep'>;
  accountStore: Pick<AccountStore, 'syncDisplay'>;
  /** How a picture is scaled down and encoded before it is stored, and the clock a retry is timed on. */
  platform: Pick<PlatformPort, 'images' | 'now'>;
}

/** The profile store, and what it lends: the services modules borrow of it, registered by the composition. */
export interface ProfileStoreWithLends {
  store: ProfileStore;
  lends: { moduleHostServices: ModuleHostServices };
}

export function createProfileStore(deps: ProfileStoreDeps): ProfileStoreWithLends {
  const { reactivity, firstScreen, credential, toasts } = deps;
  const { signal, memo, untrack, batch } = reactivity;
  const session = deps.sessionStore;
  const modelAdmin = deps.modelAdminStore;
  const accounts = deps.accountStore;
  const { images, now } = deps.platform;

  const [rawProfiles, setRawProfiles] = signal<AgentProfileSummary[]>([]);
  const [pendingAvatar, setPendingAvatarSignal] = distinctSignal(reactivity, '');
  /**
   * DIDs whose fetch has settled, however it settled.
   *
   * A list in a signal rather than a plain `Set`, because this is read from a memo and a mutated
   * Set does not notify. Only ever appended to, so identity comparison on the array is enough.
   */
  const [fetchedDids, setFetchedDids] = signal<string[]>([]);
  const [namePromptDismissed, setNamePromptDismissed] = distinctSignal(reactivity, false);

  function markFetched(did: string): void {
    const prev = untrack(fetchedDids);
    if (!prev.includes(did)) setFetchedDids([...prev, did]);
  }

  /**
   * The cache, with a display name on every row.
   *
   * Derived here rather than written by each of the half-dozen paths that put a profile into the
   * cache — a fetch, an edit, an avatar upload, first-run setup — because one of them would forget,
   * and a name that is present on most rows is worse than one that is absent from all of them.
   *
   * This is the single decoration point for everything downstream: `spaceStore.members` and
   * `presence.peers` are both built by mapping over this accessor, and `$identities` — which
   * backs the `$agent` block and the feature-module identity port — is bound to it too. So one
   * derived field reaches every list of people in the app, and no template has to spell a name out
   * of its parts again.
   */
  const cached = memo<AgentProfileSummary[]>(() =>
    rawProfiles().map((profile) => ({ ...profile, name: displayName(profile) })),
  );

  /**
   * The same cache keyed by DID, so one agent can be read without depending on the rest.
   *
   * A signal per DID rather than a memo returning a Map, and that is the whole point: each key is
   * its own dependency. A Map behind a memo would be one signal again and every reader would wake on
   * every change, which is the thing being fixed. A key is written only when that agent's profile
   * reads differently, so a peer arriving wakes the readers of that peer and leaves the others be.
   *
   * Reading a key that is **not there yet** registers a dependency on it too, which is the case
   * that decides this is workable at all: a row renders before its profile has been fetched, and
   * has to be woken when it lands.
   *
   * Written in the same update as the list (see `setProfiles`), so the index is never behind it: a
   * reader of both sees one answer.
   */
  const profileIndex = createKeyedSignals<string, AgentProfileSummary>(reactivity, sameProfile);
  /** Change the cache: the list, and in the same update the keys of the agents whose profile changed. */
  function setProfiles(update: (prev: AgentProfileSummary[]) => AgentProfileSummary[]): void {
    batch(() => {
      const prev = untrack(rawProfiles);
      const next = update(prev);
      // An update that changed nothing hands back the list it was given.
      if (next === prev) return;
      setRawProfiles(next);
      profileIndex.replace(
        next
          .filter((profile) => profile.did)
          .map((profile) => [profile.did, { ...profile, name: displayName(profile) }] as const),
      );
    });
  }
  /**
   * Which person each device key speaks for, where it speaks for one other than itself.
   *
   * A signal per key for the same reason as the index: a row about one author depends on that
   * author's key alone. Filled from the backend's `PersonPort` the first time an author is read or
   * fetched; a key nobody lists never appears here, and reads as its own person.
   */
  const personByKey = createKeyedSignals<string, string>(reactivity);
  /** The same answers as one map, for a list that has to read every key the host has resolved. */
  const [resolvedPersons, setResolvedPersons] = signal<Record<string, string>>({});
  /** The keys being asked about, and those answered with a person: never asked again. */
  const personAsked = new Set<string>();
  /**
   * When each key that nobody listed was last asked about. A miss is not for good: the person may
   * link the device a moment later, or the identity store may have been unreachable. The port asks
   * the backend again after its own miss TTL; this only keeps a read from asking the port on every
   * frame in between.
   */
  const personMissedAt = new Map<string, number>();

  /** Record that `did` speaks for `person`, and read the person's profile. */
  function settlePerson(did: string, person: string): void {
    personMissedAt.delete(did);
    batch(() => {
      personByKey.set(did, person);
      const prev = untrack(resolvedPersons);
      if (prev[did] !== person) setResolvedPersons({ ...prev, [did]: person });
    });
    void fetchProfile(person);
  }

  function resolvePerson(did: string): void {
    if (!did || personAsked.has(did)) return;
    // Who I am is the session's to say, from the read it made of who this device speaks for: none of
    // my own DIDs is asked of the backend, so the person every list and check uses is that one answer.
    // It is recorded as an answer would be, a turn later, so the people list holds my person too.
    if (untrack(session.ownDids).includes(did)) {
      const person = untrack(session.me)?.person;
      if (!person || person === did) return;
      personAsked.add(did);
      void Promise.resolve().then(() => settlePerson(did, person));
      return;
    }
    const missedAt = personMissedAt.get(did);
    if (missedAt !== undefined && now() - missedAt < PERSON_MISS_RETRY_MS) return;
    const persons = untrack(session.backendPorts)?.persons;
    if (!persons) return;
    personAsked.add(did);
    persons
      .personOf(did)
      .then((person) => {
        if (!person || person === did) {
          personAsked.delete(did);
          personMissedAt.set(did, now());
          return;
        }
        settlePerson(did, person);
      })
      .catch((err) => {
        personAsked.delete(did);
        personMissedAt.set(did, now());
        console.warn(`ProfileStore: could not resolve who ${did} speaks for`, err);
      });
  }

  /** The person a DID speaks for: a device's person once known, anything else itself. */
  const personOf = (did: string): string => {
    if (!did) return '';
    // My own devices are known from the session before any backend answers, so this agent is one
    // person in every list from the first frame.
    const me = session.me();
    if (me?.person && did !== me.person && me.dids?.includes(did)) return me.person;
    // Asked here as well as on a profile read: a function counting people reads only this.
    resolvePerson(did);
    return personByKey.get(did) ?? did;
  };

  const profileFor = (did: string): AgentProfileSummary | undefined => {
    if (!did) return undefined;
    resolvePerson(did);
    const person = personOf(did);
    if (person === did) {
      // Asked for a person by their own DID: drawn through one of their devices, as a byline is, so
      // a person who has published nothing yet reads as their device under every DID.
      const through = didsOf(did).find((key) => key !== did);
      return through ? profileFor(through) : profileIndex.get(did);
    }
    // My own person is drawn from this device's profile: it is the one edited here, so it is
    // never behind what the person just saved.
    const me = session.me();
    const myDid = me?.did;
    const byPerson = myDid && me?.person === person ? profileIndex.get(myDid) : profileIndex.get(person);
    return profileAsPerson(did, person, byPerson, profileIndex.get(did));
  };

  /**
   * The cache as a list of people — see `ProfileStore.profiles`. The cache itself stays keyed by
   * whatever DID was fetched, which is what `profileFor` and every write path read.
   */
  const didsOf = (person: string): string[] => {
    if (!person) return [];
    const dids = new Set([person]);
    const me = session.me();
    if (me?.person === person) for (const did of me.dids ?? []) dids.add(did);
    for (const [key, of] of Object.entries(resolvedPersons())) if (of === person) dids.add(key);
    return [...dids];
  };

  /**
   * The cache as `identity.profiles` lists it — see `ProfileStore.profiles`. Every DID fetched, and
   * every person a fetched key was resolved to, each answered as its person. A person's own entry is
   * drawn as their devices are, so a person who has published nothing yet reads as their device's
   * profile under every DID, the person's included.
   */
  const profiles = memo<AgentProfileSummary[]>(() => {
    const dids = new Set(cached().map((profile) => profile.did));
    for (const person of Object.values(resolvedPersons())) dids.add(person);
    const out: AgentProfileSummary[] = [];
    for (const did of dids) {
      if (!did) continue;
      const answer = profileFor(did);
      if (!answer) continue;
      const { device: _signer, devices: _keys, ...profile } = answer;
      out.push({ ...profile, did });
    }
    return out;
  });

  // In-flight deduplication for fetchProfile — prevents concurrent fetches for the same DID
  const inflightFetches = new Map<string, Promise<void>>();
  /** Starts an in-flight fetch that is waiting for the first screen — see `fetchProfile`. */
  const startDeferred = new Map<string, () => void>();
  /** Resolves when the first screen is up, or when the fetch for `did` is told to start anyway. */
  function deferred(did: string): Promise<void> {
    return new Promise<void>((resolve) => {
      startDeferred.set(did, resolve);
      void firstScreen.whenOpen().then(resolve);
    });
  }
  /**
   * When each DID was last written locally, so a fetch that started earlier cannot land on top of
   * a newer local edit.
   *
   * The boot sequence fires `fetchProfile(ownDid)` without awaiting it. During first-run setup that
   * fetch is issued while the profile is still empty, and resolves *after* the setup writes the
   * name — so it replaced the name with the empty profile it had read. The picture survived only
   * because it is written later still, which is why this looked like "the name does not save but
   * the image does".
   */
  /**
   * Ordering between a local write and an in-flight fetch, as a counter rather than a clock.
   *
   * These were `Date.now()`, compared with `>`. On a first run the unlock handler fires
   * `fetchProfile` for an agent whose profile has not been published yet, and setup writes the name
   * as soon as that handler returns — the same millisecond. Equal timestamps fail a strict `>`, so
   * the empty response was not dropped and it overwrote the name. The name only appeared after a
   * reload, when the fetch finally read something real.
   *
   * A counter has no resolution to lose: any write between a fetch starting and finishing moves it.
   */
  let writeSequence = 0;
  const lastLocalWrite = new Map<string, number>();

  function markLocallyWritten(did: string): void {
    lastLocalWrite.set(did, ++writeSequence);
  }

  const ownProfile = memo(() => {
    const myDid = session.me()?.did;
    return myDid ? profileIndex.get(myDid) : undefined;
  });

  const ownProfileLoaded = memo(() => {
    const myDid = session.me()?.did;
    return !!myDid && fetchedDids().includes(myDid);
  });

  /**
   * Whether to ask this agent what they are called.
   *
   * Every clause is a state this must NOT fire in, and each of them is reachable:
   *
   * - Before the app is up. The boot screen collects a name on the one path where WE creates the
   *   agent itself; a second prompt over the top of it would be asking twice.
   * - Before the own-profile fetch has answered — see {@link ownProfileLoaded}.
   * - After it has been waved away this session.
   *
   * Tests the stored fields rather than `name`, which now falls back to a placeholder and so is
   * never empty. That is the trap in reading a display value to decide anything: it always has an
   * answer, and the answer is not about the data.
   */
  const needsName = memo(() => {
    if (namePromptDismissed()) return false;
    if (session.bootState() !== 'ready') return false;
    // The credit screen is the one question while it is up; the name is asked after it.
    if (session.creditGate()) return false;
    if (!ownProfileLoaded()) return false;
    const mine = ownProfile();
    return !mine || (!mine.firstName && !mine.lastName && !mine.handle);
  });

  /**
   * Fetch a profile from that agent's public dataset and add it to the cache.
   * No-ops if the DID is already cached with actual profile data — a blank cached entry
   * (failed/raced fetch, or no profile published yet) is retried rather than stuck forever.
   * Deduplicates concurrent calls for the same DID.
   */
  async function fetchProfile(did: string): Promise<void> {
    const cleanedDid = did.replace('did://', '');
    resolvePerson(cleanedDid);
    const known = untrack(() => profileIndex.get(cleanedDid));
    if (known && !isProfileEmpty(known)) {
      // Already answered — by an earlier fetch or by a local write. Marking it here as well as in
      // the settle path is what keeps `ownProfileLoaded` true across the re-calls this no-ops on.
      markFetched(cleanedDid);
      return;
    }

    const existing = inflightFetches.get(cleanedDid);
    if (existing) {
      /*
        Asked before it was known to be this agent's — `me()` had not answered yet — and so put
        behind the first screen. Asked again now that it is, it starts at once: the boot asks for its
        own the moment `me()` answers, and the name prompt waits on that answer.
      */
      if (cleanedDid === session.me()?.did?.replace('did://', '')) startDeferred.get(cleanedDid)?.();
      return existing;
    }

    const profilePort = session.backendPorts()?.profiles;
    // No port, no answer: leaving this unmarked is deliberate, so nothing downstream reads a
    // backend that never arrived as "asked, and they have no name".
    if (!profilePort) return;

    const startedAt = writeSequence;
    /*
      Somebody else's profile waits for the first screen (see `shared/firstScreen.ts`): before it is
      up, the ones asked for are the members' and the people present, which the first page does not
      draw. The Feed asks for its authors as its rows land, which is when the screen opens. This
      agent's own is asked at once — the boot waits on it to know whether to ask for a name.
    */
    const ownDid = session.me()?.did?.replace('did://', '');
    const read = () => profilePort.get(cleanedDid);
    // Asked at once when it may be, rather than a turn later; untracked, as a caller's effect is not about the gate.
    const now = cleanedDid === ownDid || untrack(() => firstScreen.open());
    const promise = (now ? read() : deferred(cleanedDid).then(read))
      .then((summary) => {
        // A local edit made since this fetch began is newer than what it read. Dropping the
        // response is correct: the next fetch will pick up the published value.
        if ((lastLocalWrite.get(cleanedDid) ?? 0) > startedAt) return;
        setProfiles((prev) => {
          const idx = prev.findIndex((a) => a.did === cleanedDid);
          if (idx === -1) return [...prev, summary];
          const next = [...prev];
          next[idx] = summary;
          return next;
        });
      })
      .catch((err) => {
        console.warn(`ProfileStore: fetchProfile failed for ${cleanedDid}`, err);
      })
      .finally(() => {
        inflightFetches.delete(cleanedDid);
        startDeferred.delete(cleanedDid);
        // Settled, not succeeded. A failed fetch is still an answer for the purposes of "stop
        // waiting" — the alternative is a prompt that never appears on a flaky connection.
        markFetched(cleanedDid);
      });

    inflightFetches.set(cleanedDid, promise);
    return promise;
  }

  /**
   * Set a profile image, or remove it with null — one action for both, as a picker emits either.
   */
  async function setOwnProfileImage(field: 'avatar' | 'coverImage', image: File | null): Promise<void> {
    if (field !== 'avatar' && field !== 'coverImage') return;
    if (image instanceof File) return setProfileImage(field, image);
    if (image === null || image === undefined) return clearProfileImage(field);
  }

  /**
   * Upload a profile image and write its expression URL to the agent's public dataset.
   * Optimistically updates the cache with the data URI for immediate display.
   */
  async function setProfileImage(field: 'avatar' | 'coverImage', imageFile: File): Promise<void> {
    const myDid = session.me()?.did;
    const profilePort = session.backendPorts()?.profiles;
    if (!myDid || !profilePort) return;

    const fileData = await compressImageToFileData(
      images,
      imageFile,
      field === 'avatar' ? 'profile-image' : 'cover-image',
      field === 'avatar' ? PROFILE_AVATAR_PX : undefined,
    );
    // data_base64 from compressImageToFileData is raw base64 (no "data:" prefix) — rebuild the data URI
    // the same way the read path does when resolving it back after a refetch.
    const dataUri = `data:${fileData.file_type};base64,${fileData.data_base64}`;
    const expressionUrl = await profilePort.uploadFile(uploadOf(fileData));

    markLocallyWritten(myDid);
    setProfiles((prev) => {
      const existing = prev.find((a) => a.did === myDid);
      if (!existing) return prev;
      return [...prev.filter((a) => a.did !== myDid), { ...existing, [field]: dataUri }];
    });

    const publishKey = field === 'avatar' ? 'avatarUrl' : 'coverImageUrl';
    await profilePort.publish({ [publishKey]: expressionUrl });

    // Mirror the picture onto the account so the locked sign-in screen stays current. Avatar only
    // — a cover image is not what identifies someone in a list.
    if (field === 'avatar') void cacheAvatarOnAccount(dataUri);
  }

  /**
   * Remove a profile image.
   *
   * Publishing an empty value is what clears it: the adapter removes the existing links for that
   * predicate whenever the key is present, and only adds one back when there is a value. So this
   * is the same call as setting one, minus the upload.
   */
  async function clearProfileImage(field: 'avatar' | 'coverImage'): Promise<void> {
    const myDid = session.me()?.did;
    const profilePort = session.backendPorts()?.profiles;
    if (!myDid || !profilePort) return;

    markLocallyWritten(myDid);
    setProfiles((prev) => {
      const existing = prev.find((a) => a.did === myDid);
      if (!existing) return prev;
      return [...prev.filter((a) => a.did !== myDid), { ...existing, [field]: undefined }];
    });

    const publishKey = field === 'avatar' ? 'avatarUrl' : 'coverImageUrl';
    await profilePort.publish({ [publishKey]: '' });

    // The sign-in screen caches the avatar so a locked session has something to show; clearing the
    // profile has to clear that too, or the old face outlives the profile it came from.
    if (field === 'avatar') void accounts.syncDisplay({ avatar: '' });
  }

  /**
   * Update the agent's location in their public dataset.
   * Pass a partial object — missing lat/lng are merged from the existing cached location.
   */
  async function updateOwnLocation(update: {
    latitude?: number;
    longitude?: number;
    city?: string;
    country?: string;
    countryCode?: string;
  }): Promise<void> {
    const myDid = session.me()?.did;
    const profilePort = session.backendPorts()?.profiles;
    if (!myDid || !profilePort) return;

    const existingLoc = profileIndex.get(myDid)?.location;
    const lat = update.latitude ?? existingLoc?.latitude;
    const lng = update.longitude ?? existingLoc?.longitude;
    if (lat == null || lng == null) return;

    const merged = {
      latitude: lat,
      longitude: lng,
      city: 'city' in update ? update.city : existingLoc?.city,
      country: 'country' in update ? update.country : existingLoc?.country,
    };

    markLocallyWritten(myDid);
    setProfiles((prev) => {
      const agent = prev.find((a) => a.did === myDid);
      if (!agent) return prev;
      return [...prev.filter((a) => a.did !== myDid), { ...agent, location: merged }];
    });

    await profilePort.publish({ location: merged });
  }

  /**
   * Update one or more text fields of the own profile in the public dataset.
   * Merges with the existing cached entry and writes only the provided fields.
   */
  let nameSaves = 0;

  async function updateOwnProfile(
    fields: Partial<Pick<AgentProfileSummary, 'firstName' | 'lastName' | 'handle' | 'bio'>>,
    expectedNameSave?: number,
  ): Promise<void> {
    if ('firstName' in fields || 'lastName' in fields) {
      if (expectedNameSave !== undefined && expectedNameSave !== nameSaves) return;
      if (expectedNameSave === undefined) nameSaves++;
    }
    const myDid = session.me()?.did;
    const profilePort = session.backendPorts()?.profiles;
    if (!myDid || !profilePort) return;

    markLocallyWritten(myDid);
    setProfiles((prev) => {
      const existing = prev.find((a) => a.did === myDid);
      const base: AgentProfileSummary = existing ?? { did: myDid, firstName: '', lastName: '', handle: '', bio: '' };
      return [...prev.filter((a) => a.did !== myDid), { ...base, ...fields }];
    });

    const publishFields: PublishProfileFields = {};
    if ('firstName' in fields) publishFields.firstName = fields.firstName;
    if ('lastName' in fields) publishFields.lastName = fields.lastName;
    if ('handle' in fields) publishFields.handle = fields.handle;
    if ('bio' in fields) publishFields.bio = fields.bio;

    await profilePort.publish(publishFields);

    // The account's name IS the profile's name — one identity, one DID, one label. Editing the
    // profile later therefore updates what the sign-in screen calls this account.
    if (fields.firstName) void accounts.syncDisplay({ name: fields.firstName });
  }

  function dismissNamePrompt(): void {
    setNamePromptDismissed(true);
  }

  /**
   * Answer the name prompt.
   *
   * Dismisses first and unconditionally. The publish can fail — an offline node, a locked agent —
   * and `needsName` reads the profile, so a failure without the dismissal would re-raise the modal
   * on top of the toast explaining why it failed, with the same button leading to the same place.
   * Writing `firstName` matches what the setup screen does with the single name it collects, so the
   * two entry points leave a profile in the same shape.
   */
  async function saveNameFromPrompt(name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    dismissNamePrompt();
    const mine = ++nameSaves;
    const publish = async (): Promise<void> => {
      // A retry after a top-up must not publish a name that a later save has replaced.
      if (mine !== nameSaves) return;
      try {
        await updateOwnProfile({ firstName: trimmed }, mine);
      } catch (err) {
        // A host that charges refused for want of credits: the credit screen says so, and the name is
        // published once it comes down. No toast of ours over the top of it.
        if (session.creditRefusal(err, 'profile:name', publish)) return;
        console.error('ProfileStore: could not publish the name from the prompt', err);
        toasts.error('Your name did not save. You can set it in your profile.');
      }
    };
    await publish();
  }

  async function setPendingAvatar(file: File): Promise<void> {
    const fileData = await compressImageToFileData(images, file, 'profile-image', PROFILE_AVATAR_PX);
    setPendingAvatarSignal(`data:${fileData.file_type};base64,${fileData.data_base64}`);
  }

  async function completeAccountSetup(name: string): Promise<void> {
    /*
      The password comes from the host's field, never from the caller — see `credential.ts`. A
      template asking for setup can name the account; it cannot choose, or have collected, the
      password the account is locked with.
    */
    if (!credential.confirmed()) {
      credential.touch();
      return;
    }
    await session.createAgent(credential.read());
    // createAgent leaves the boot state on 'createAgent' when it fails, having set its own error
    // for the screen to show. Going further would publish a profile for an agent that is not there.
    if (session.bootState() !== 'finishing') return;

    try {
      await updateOwnProfile({ firstName: name });

      const avatar = pendingAvatar();
      if (avatar) {
        await publishAvatarDataUri(avatar);
        setPendingAvatarSignal('');
      }
    } catch (err) {
      console.error('ProfileStore: could not publish the profile after setup', err);
      toasts.error(
        'Your account was created, but your name and picture did not save. You can set them in your profile.',
      );
    }
    // Always on: the account exists either way, and leaving someone on a spinner because a label
    // failed to write would be the worst of the available outcomes. To the AI step when there is
    // something to ask there (it finishes setting up itself), else straight to the app.
    const asking = await modelAdmin.openAiStep().catch((err) => {
      console.error('ProfileStore: could not decide whether to ask about AI', err);
      return false;
    });
    if (!asking) session.finishSetup();
  }

  /**
   * Longest edge of the copy cached on the account, in px.
   *
   * The registry is a JSON file read at every boot and caps a cached picture at ~200k characters,
   * so this copy has to be small in absolute terms. `compressImageToFileData` only scales to a
   * *proportion* of the original, which is no bound at all — a large enough photo sailed past the
   * cap, the host dropped it with a warning, and the sign-in screen fell back to initials while the
   * profile page showed the picture perfectly. Comfortably over the 120px the badge renders at.
   */
  const ACCOUNT_AVATAR_PX = 192;

  /**
   * Longest edge of the published avatar, in px.
   *
   * The same trap `ACCOUNT_AVATAR_PX` exists for, one layer out: `compressImageToFileData` scales
   * to a proportion of the original, so an uncapped upload stayed a fraction of a phone photo —
   * hundreds of kilobytes of base64 that every peer then syncs, caches and holds in memory to
   * render a 32px circle. The largest surface an avatar renders at is the 120px profile picture, so
   * this covers it at 4× device pixel ratio and everything else many times over.
   *
   * Only new uploads: an avatar already published keeps its size until it is replaced.
   */
  const PROFILE_AVATAR_PX = 512;

  /**
   * Mirror the avatar onto the account, at a size the registry will actually keep.
   *
   * Never throws: this is a side effect of publishing a profile, and a sign-in label is not worth
   * failing the write it followed.
   */
  async function cacheAvatarOnAccount(dataUri: string): Promise<void> {
    try {
      await accounts.syncDisplay({ avatar: await shrinkDataUri(images, dataUri, ACCOUNT_AVATAR_PX) });
    } catch (err) {
      console.error('ProfileStore: could not cache the avatar on the account', err);
    }
  }

  /** Upload an already-compressed data URI and publish it as the avatar. */
  async function publishAvatarDataUri(dataUri: string): Promise<void> {
    const myDid = session.me()?.did;
    const profilePort = session.backendPorts()?.profiles;
    if (!myDid || !profilePort) return;

    const fileData = dataURIToFileData(dataUri, 'profile-image');
    const expressionUrl = await profilePort.uploadFile(uploadOf(fileData));

    markLocallyWritten(myDid);
    setProfiles((prev) => {
      const existing = prev.find((a) => a.did === myDid);
      const base: AgentProfileSummary = existing ?? { did: myDid, firstName: '', lastName: '', handle: '', bio: '' };
      return [...prev.filter((a) => a.did !== myDid), { ...base, avatar: dataUri }];
    });

    await profilePort.publish({ avatarUrl: expressionUrl });
    void cacheAvatarOnAccount(dataUri);
  }

  /**
   * Lend feature modules the same directory the `$agent` block reads.
   *
   * A module cannot join an agent id to a face on its own: presence carries ids only, on purpose,
   * and a module has no way to name a host store. Without this the call module drew the generic
   * person glyph for everyone — its own comment said as much, and said it would stay that way until
   * an identities port existed. This is that port.
   *
   * `get` reads `profileFor` inside the call, so a module reading it in a derived value re-runs when
   * a profile lands. The name is assembled here rather than in each module, because how a host makes
   * a display name out of the fields it holds is the host's business.
   *
   * Returned, and registered by the composition (`wireHost`).
   */
  const moduleHostServices: ModuleHostServices = {
    /*
      A module's one way to say something outside its own panels — see `notify` on the contract.

      Lent from here because this store already lends the other services a module reads about
      people, and because the host is what decides that "tell somebody" means a toast.
    */
    notify: (tone, message, options) => {
      const from = options?.from;
      const look = {
        ...(options?.icon && { icon: options.icon }),
        ...(from && { from: { name: from.name, image: from.avatar, hash: from.id } }),
      };
      // Only news and outcomes carry a button: a warning or an error says what went wrong.
      if (tone === 'info') toasts.info(message, options?.duration, options?.action, look);
      else if (tone === 'success') toasts.success(message, options?.duration, options?.action, look);
      else toasts[tone](message, options?.duration);
    },
    identities: {
      get: (agentId) => {
        // `profileFor` rather than a scan of `profiles()`: a module reading this in a derived
        // value depends on the one agent it asked about, not on the whole cache.
        const profile = profileFor(agentId);
        if (!profile) return undefined;
        // The rule this used to inline now lives in `displayName`, applied once when the cache is
        // decorated — so a module and a template can no longer disagree about someone's name. That
        // includes the placeholder for an agent with no name at all: a call tile and a byline should
        // not differ on what an unnamed peer is called, and `displayName` is where that is decided.
        return {
          name: profile.name,
          avatar: profile.avatar,
          ...(profile.kind ? { kind: profile.kind } : {}),
          ...(profile.device ? { person: profile.did } : {}),
        };
      },
      // Settles once the host has its answer, for a module labelling a list of people.
      fetch: (agentId) =>
        fetchProfile(agentId).then(
          () => undefined,
          () => undefined,
        ),
    },
    /*
      A file a module hands the person — a call's transcript. Lent beside `notify` for the same reason:
      what "give somebody a file" means (a save dialog, or a download) is the host's to decide.
    */
    saveFile: (file) => saveFile(file),
  };

  const store: ProfileStore = {
    profiles,
    profileFor,
    personOf,
    didsOf,
    ownProfile,
    ownProfileLoaded,
    needsName,
    pendingAvatar,
    setPendingAvatar,
    saveNameFromPrompt,
    dismissNamePrompt,
    completeAccountSetup,
    fetchProfile,
    updateOwnProfile,
    setOwnProfileImage,
    updateOwnLocation,
  };

  return { store, lends: { moduleHostServices } };
}
