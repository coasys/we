/**
 * AD4M implementations of the lifecycle half of the backend contract
 * (`DatasetLifecyclePort` + `AgentSessionPort`) — wrapping the exact `client.perspective.*`,
 * `client.neighbourhood.*`, and `client.agent.*` calls the app shell's stores previously made
 * directly. Datasets are perspectives; shared datasets are neighbourhoods.
 */
import { Ad4mClient, Perspective, type PerspectiveProxy, PerspectiveState } from '@coasys/ad4m';
import {
  AgentExistsError,
  type AgentSessionPort,
  CredentialsRefusedError,
  type DatasetChangeHandlers,
  type DatasetLifecyclePort,
  type DatasetRef,
  type DatasetSyncState,
  parseServerUrl,
  SessionTimeoutError,
  type SharingOption,
} from '@we/backend-shared';

import { ensureFileStorageLanguage } from './agentHelpers';
import { isOwnPerspective } from './ownership';
import { rpcStatus } from './rpcStatus';
import { createStoreFormatCheck, OlderStoreError } from './storeFormat';

const SCHEME = 'neighbourhood://';

/** Template parameters a template may declare and still publish without a value. */
const OPTIONAL_TEMPLATE_PARAMS = ['description'];

/**
 * The server link language names its room `UID` and carries a default `SERVER_URL` (its
 * universe's link server, filled in when the language is built), so a template declaring `UID` can
 * publish with no server configured: the executor only replaces a variable it is given a value
 * for. Builds before that named the room
 * `ROOM_ID` and had no default, so they still need a configured server.
 */
const ROOM_PARAMS = ['UID', 'ROOM_ID'];
const hasDefaultServer = (params: readonly string[]) => params.includes('UID');

/** What a template that declares no parameters has always been given. */
const pick = ({ uid, name }: Record<string, string>) => ({ uid, name });

export interface Ad4mLifecycleOptions {
  /**
   * The link server a shared space syncs through unless somebody picks another, from the
   * deployment's seed (`ad4m.linkServerUrl`), offered first. After it comes the link server of the
   * universe the executor runs in, as the executor reports it (`runtime.info().universe.linkServer`);
   * AD4M's servers in other universes are never offered, for universes share nothing. Without a seed
   * server, a build of the server link language too old to have a default server is not offered.
   */
  linkServerUrl?: string;
  /**
   * Development only: where this machine's build of the server link language bundle is, or null.
   *
   * Until the bootstrap seed ships the server link language (coasys/ad4m#1037), a node does not
   * know the template, so there is nothing to offer however the deployment is configured. Given a
   * bundle and a `linkServerUrl`, the adapter publishes it and adds it to the node's known
   * templates the first time templates are listed — after sign-in, since publishing a language
   * needs an unlocked agent. Skipped when the node already knows a server template.
   */
  devLinkLanguageBundle?: () => Promise<string | null>;
  /**
   * The host's timers, which the ownership wait's deadline runs on ({@link OWN_DID_WAIT_MS}).
   * Absent: the runtime's own `setTimeout`/`clearTimeout`.
   */
  timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(id: unknown): void;
  };
}

/** The meta the server link language is published with — its declared parameters are what matter. */
const SERVER_LINK_LANGUAGE_META = {
  name: 'server-link-language',
  description: 'AD4M link language that syncs through a self-hosted link-server',
  sourceCodeLink: 'https://github.com/coasys/ad4m/tree/dev/bootstrap-languages/server-link-language',
  possibleTemplateParams: ['SERVER_URL', 'UID'],
};

/**
 * How long past the client's own RPC timeout an unlock or generate is still waited for.
 *
 * That timeout (30s) abandons the reply, not the work. The executor carries on starting Holochain
 * and loading languages, then announces the result with an `agent-status-changed` event — so a
 * 408 on these two calls means "still going", and a cold start can legitimately outlast 30s.
 */
const SESSION_SETTLE_MS = 150_000;

/**
 * What the executor says when the passphrase does not decrypt the keystore (`wallet.rs`), in the
 * current format and the legacy one. It answers this as a plain 500, the status it gives every
 * internal fault too, so the text is the only thing that tells the two apart. A damaged keystore
 * gets the same words: decryption cannot say which it was.
 *
 * Matched here and nowhere above. If the executor changes the words, the refusal is shown as a
 * sign-in failure with its reason, not as a wrong password.
 */
const WRONG_PASSPHRASE = 'wrong passphrase or corrupt keystore';

/**
 * How long `list` and a subscription's first comparisons wait for the agent's DID — see
 * `ownDidWithin`. An executor that does not answer `agent.me` inside it keeps the caller to the
 * unfiltered view until it does.
 */
const OWN_DID_WAIT_MS = 5_000;

/**
 * Each perspective state, as the contract names where a dataset's sync stands. Keyed by the states'
 * values, which the type checks: the SDK's constant for the second is misspelt
 * (`NeighboudhoodCreationInitiated`), so a key read through it would be `undefined`.
 */
const SYNC_STATE: Record<PerspectiveState, DatasetSyncState> = {
  PRIVATE: 'local',
  NEIGHBOURHOOD_CREATION_INITIATED: 'creating',
  NEIGHBOURHOOD_JOIN_INITIATED: 'joining',
  LINK_LANGUAGE_FAILED_TO_INSTALL: 'failed',
  LINK_LANGUAGE_INSTALLED_BUT_NOT_SYNCED: 'syncing',
  SYNCED: 'synced',
};

/** A state this build does not know yet counts as still syncing: neither done nor failed. */
const syncStateOf = (state: PerspectiveState): DatasetSyncState => SYNC_STATE[state] ?? 'syncing';

function toRef(p: PerspectiveProxy): DatasetRef {
  return {
    id: p.uuid,
    name: p.name,
    ...(p.sharedUrl ? { sharedUri: p.sharedUrl, sharedId: p.sharedUrl.replace(SCHEME, '') } : {}),
    // A proxy that has not heard its state yet says nothing of it.
    ...(p.state ? { syncState: syncStateOf(p.state) } : {}),
    handle: p,
  };
}

export function createAd4mDatasetLifecycle(
  backendClient: unknown,
  options: Ad4mLifecycleOptions = {},
): DatasetLifecyclePort {
  const client = backendClient as Ad4mClient;
  const timers = options.timers ?? {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: unknown) => clearTimeout(id as never),
  };

  /**
   * Asked before any dataset leaves this adapter: every write needs the handle it gives out, so none
   * reaches an executor whose store is older than this build writes for. See `storeFormat.ts`.
   */
  const checkStore = createStoreFormatCheck();

  /** The SDK's handle for one perspective. The SDK keeps one per uuid and brings it up to date in place. */
  const listed = async (uuid: string): Promise<PerspectiveProxy | undefined> =>
    (await client.perspective.all()).find((p) => p.uuid === uuid);

  /**
   * AD4M keeps its own bookkeeping in perspectives too: the "Agent perspective …" ones the executor
   * materialises for peers. They are not user datasets, so they never leave this adapter — which
   * datasets are an implementation detail of the backend is the backend's question, not the shell's.
   */
  const isBackendBookkeeping = (p: PerspectiveProxy): boolean =>
    !!p.name?.toLowerCase().startsWith('agent perspective');

  /**
   * This agent's DID, read once: what `isOwnPerspective` compares owners with, so an operator's
   * client does not list a hosted user's perspectives as its own datasets. Null when the agent cannot
   * be read, which hides nothing.
   */
  let ownDid: string | null = null;
  let ownDidRead: Promise<void> | undefined;
  /**
   * Each open subscription's "the DID landed" callback. An answer arriving where there was none —
   * whichever caller's read produced it — re-filters what unfiltered mode showed, so every
   * subscription hears the removal then rather than on the next perspective snapshot.
   */
  const ownDidListeners = new Set<() => void>();
  const readOwnDid = (): Promise<void> =>
    (ownDidRead ??= Promise.resolve()
      .then(() => client.agent.me())
      .then((agent) => {
        const did = agent?.did ?? null;
        const established = ownDid === null && did !== null;
        ownDid = did;
        if (established) for (const listener of ownDidListeners) listener();
        // An answered read naming no DID yet — the agent is still being made — is not the
        // answer either: the next caller asks again rather than unfiltering for good.
        if (did === null) ownDidRead = undefined;
      })
      .catch(() => {
        // A failed read is not an answer: the next caller tries again rather than hiding nothing.
        ownDidRead = undefined;
      }));

  /**
   * The DID wait must not hold dataset work behind a slow identity answer: past it, `list` gives
   * the unfiltered answer and a subscription's comparisons run unfiltered — removal events
   * delivered as they come — until the DID lands and what was shown is reconciled against the
   * filter. The filter hides hosted users' perspectives; it removes nothing.
   */
  const ownDidWithin = (ms: number): Promise<'settled' | 'expired'> => {
    let timer: unknown;
    const expired = new Promise<'expired'>((resolve) => {
      timer = timers.setTimeout(() => resolve('expired'), ms);
    });
    return Promise.race([readOwnDid().then(() => 'settled' as const), expired]).then((outcome) => {
      timers.clearTimeout(timer);
      return outcome;
    });
  };

  /**
   * The refs the last `list` returned: a caller keeps them. A `list` answered while the DID was
   * still out includes a hosted user's perspective, so a subscription whose DID read then succeeds
   * must tell that caller each returned ref the filter drops — announced removed, since as far as
   * the caller knows it left. The same read also names ids removed between the `list` and the
   * subscription opening, which no snapshot could have shown the subscription.
   */
  let returned = new Map<string, DatasetRef>();

  /** The user datasets among the SDK's perspectives, as refs in an array of the caller's own. */
  const toRefs = (perspectives: PerspectiveProxy[]): DatasetRef[] =>
    perspectives.filter((p) => !isBackendBookkeeping(p) && isOwnPerspective(p.owners, ownDid)).map(toRef);

  /**
   * The servers a server template is offered with, the deployment's own first and each once, then
   * the executor's universe server, each kept only if `parseServerUrl` accepts it. It is read each
   * time (one cheap call, and an executor that could not answer yet may later); a failed read or an
   * executor too old to answer offers only the seed's server, if any.
   */
  const linkServers = async (): Promise<string[]> => {
    let universeServer: string | undefined;
    try {
      universeServer = (await client.runtime.info())?.universe?.linkServer || undefined;
    } catch {
      universeServer = undefined;
    }
    // The same check an explicit server gets, then each once: `https://x/` and `https://x` are one.
    const parsed = [options.linkServerUrl, universeServer].map((url) => (url ? parseServerUrl(url) : null));
    return [...new Set(parsed.filter((url): url is string => !!url))];
  };

  /**
   * The servers one server template is offered with. An old build (one without `UID`) gets only
   * the deployment's own server, the one it is offered for: nobody has checked that it can talk to
   * the servers AD4M runs today.
   */
  const serversFor = (params: readonly string[] | null, offered: string[]): string[] =>
    params && !hasDefaultServer(params) ? [options.linkServerUrl!] : offered;

  /**
   * The values `publish` can give a template's parameters, for one neighbourhood.
   *
   * `uid` and the room are fresh each time, so every neighbourhood gets its own link language and,
   * on a link server, its own room — which the server creates when the first agent connects, so
   * there is nothing to provision. The room goes under both names the server link language has used
   * (see `ROOM_PARAMS`); only the one a template declares is sent. `SERVER_URL` is sent whenever a
   * server is named: the language should sync through that one rather than through whatever its
   * bundle defaults to. With none (nothing configured, nothing reported) the language's own default
   * applies. `description` is absent on purpose:
   * templates declaring it treat it as optional.
   */
  function templateValues(datasetName: string, server?: string): Record<string, string> {
    const room = crypto.randomUUID();
    return {
      uid: crypto.randomUUID(),
      name: `${datasetName}-link-language`,
      ...Object.fromEntries(ROOM_PARAMS.map((param) => [param, room])),
      ...(server ? { SERVER_URL: server } : {}),
    };
  }

  /**
   * Parameters a template declares that `publish` has no value for — empty when it can publish.
   *
   * `SERVER_URL` is sent only when a server is named or offered; otherwise the template's own
   * default applies. An old build (one without `UID`) is still only offered where the deployment
   * named its server, as before. See `serversFor`.
   */
  function unfillableParams(params: readonly string[]): string[] {
    const fillable = new Set([...Object.keys(templateValues('', 'server')), ...OPTIONAL_TEMPLATE_PARAMS]);
    if (!options.linkServerUrl && !hasDefaultServer(params)) fillable.delete('SERVER_URL');
    return params.filter((param) => !fillable.has(param));
  }

  /**
   * The known templates with their names and declared parameters, in one call: the executor
   * returns each with its meta and leaves out one whose meta it cannot read. `params` is null when
   * a template declares none — it is then taken to want what every link language here has always
   * been given.
   */
  interface LanguageMetaLike {
    address: string;
    name?: string;
    possibleTemplateParams?: string[] | null;
  }

  async function knownTemplates(): Promise<Array<{ address: string; name: string; params: string[] | null }>> {
    const metas = ((await client.runtime.knownLinkLanguageTemplates()) ?? []) as unknown[];
    /*
      An executor from before templates came with their metas answers with bare addresses. Read
      either, and drop anything with no address: a template that cannot be named cannot be chosen,
      and listed it showed as a nameless option that published nothing.
    */
    return metas
      .map((m) => (typeof m === 'string' ? { address: m } : (m as Partial<LanguageMetaLike>)))
      .filter((m): m is LanguageMetaLike => typeof m?.address === 'string' && m.address !== '')
      .map((m) => ({
        address: m.address,
        name: m.name || m.address,
        params: m.possibleTemplateParams ?? null,
      }));
  }

  /** See `Ad4mLifecycleOptions.devLinkLanguageBundle`. Settles once; a failure is retried next list. */
  let devRegistration: Promise<void> | undefined;
  function registerDevServerTemplate(): Promise<void> {
    if (!options.devLinkLanguageBundle || !options.linkServerUrl) return Promise.resolve();
    devRegistration ??= (async () => {
      const bundle = await options.devLinkLanguageBundle?.();
      if (!bundle) return;
      if ((await knownTemplates()).some((t) => t.params?.includes('SERVER_URL'))) return;
      const published = await client.languages.publish(bundle, SERVER_LINK_LANGUAGE_META);
      // The store keeps the first meta published under an address and hands it back for a repeat
      // publish of the same bytes. Registering a build whose stored meta names other parameters
      // would add a template the list then hides, with nothing said about why.
      if (!published.possibleTemplateParams?.includes('SERVER_URL')) {
        console.warn(
          `[lifecycle] not registering ${published.address}: the language store already holds that build with ` +
            `template parameters ${JSON.stringify(published.possibleTemplateParams)}, not SERVER_URL/UID.`,
        );
        return;
      }
      await client.runtime.addKnownLinkLanguageTemplates([published.address]);
      console.info(`[lifecycle] registered the local server link language build as ${published.address}`);
    })().catch((error) => {
      devRegistration = undefined;
      console.warn('[lifecycle] could not register the local server link language build:', error);
    });
    return devRegistration;
  }

  /**
   * The link language templates `publish` can actually instantiate, server ones first.
   *
   * A template declaring a parameter `publish` cannot fill is left out rather than offered: it
   * would be published with that parameter still a placeholder and never sync. That is what hides
   * an old build of the server link language on a deployment that has not named a link server. A
   * server template lists the servers it can be published with (see `serversFor`).
   *
   * The first entry is the default, and the node's own order says nothing: AD4M sorts known
   * templates by address, which is a hash. So templates syncing through a server go first: a server
   * link language syncs a new space as soon as it is shared, with no peer online. Peer-to-peer stays
   * one choice away in the picker.
   */
  async function publishableTemplates(): Promise<SharingOption[]> {
    await registerDevServerTemplate();
    const [templates, servers] = await Promise.all([knownTemplates(), linkServers()]);
    return templates
      .map(({ address, name, params }): SharingOption | null => {
        if (params && unfillableParams(params).length) return null;
        return params?.includes('SERVER_URL')
          ? { id: address, name, kind: 'server' as const, servers: serversFor(params, servers) }
          : { id: address, name, kind: 'peer-to-peer' as const };
      })
      .filter((t) => t !== null)
      .sort((a, b) => Number(b.kind === 'server') - Number(a.kind === 'server'));
  }

  return {
    sharedIdOf: (uri) => uri.replace(SCHEME, ''),
    async list() {
      const [perspectives] = await Promise.all([client.perspective.all(), ownDidWithin(OWN_DID_WAIT_MS)]);
      await checkStore(perspectives);
      const refs = toRefs(perspectives);
      // What callers of `list` hold, so a later subscription can reconcile refs the filter drops.
      returned = new Map(refs.map((ref) => [ref.id, ref]));
      return refs;
    },

    async get(id) {
      const p = await listed(id);
      if (!p) return null;
      await checkStore([p]);
      return toRef(p);
    },

    async create(name) {
      const made = await client.perspective.add(name);
      try {
        await checkStore([made]);
      } catch (error) {
        // Nothing is in it yet, and nobody was told of it.
        if (error instanceof OlderStoreError) await client.perspective.remove(made.uuid);
        throw error;
      }
      return toRef(made);
    },

    async remove(id) {
      await client.perspective.remove(id);
    },

    /**
     * Publish a local dataset as a neighbourhood. The returned URL is captured by the caller; the
     * handle shows it from the next `list` or `get`.
     */
    /**
     * `sharing` is a link-language template's address, as `sharingOptions` lists them; `server` is
     * the `SERVER_URL` a server template is given.
     */
    async publish(id: string, publishOptions?: { sharing?: string; server?: string }) {
      const server = publishOptions?.server
        ? (parseServerUrl(publishOptions.server) ?? undefined)
        : (await linkServers())[0];
      if (publishOptions?.server && !server)
        throw new Error(`publish: ${publishOptions?.server} is not an http(s) address.`);
      const p = await listed(id);
      if (!p) throw new Error(`publish: no dataset with id ${id}`);
      const templateAddress = publishOptions?.sharing || (await publishableTemplates())[0]?.id;
      if (!templateAddress) throw new Error('No link language templates available to publish neighbourhood.');
      const template = (await knownTemplates()).find((t) => t.address === templateAddress);
      if (!template) throw new Error(`publish: ${templateAddress} is not a known link language template.`);
      const { params } = template;
      const missing = params ? unfillableParams(params) : [];
      if (missing.length) {
        throw new Error(`publish: the chosen link language needs ${missing.join(', ')}, which is not configured.`);
      }
      // Only what the template declares, so a Holochain template is never handed a server URL.
      const values = templateValues(p.name, server);
      const templateData = JSON.stringify(
        params ? Object.fromEntries(params.filter((k) => k in values).map((k) => [k, values[k]])) : pick(values),
      );
      const linkLanguage = await client.languages.applyTemplateAndPublish(templateAddress, templateData);
      const uri = await client.neighbourhood.publishFromPerspective(id, linkLanguage.address, new Perspective([]));
      return { uri, sharedId: uri.replace(SCHEME, '') };
    },

    sharingOptions: publishableTemplates,

    async join(idOrUri) {
      // Accept a bare shared id: this backend's URIs carry the neighbourhood scheme.
      const uri = idOrUri.includes('://') ? idOrUri : SCHEME + idOrUri;
      await checkStore(await client.perspective.all());
      const { uuid } = await client.neighbourhood.joinFromUrl(uri);
      const joined = await listed(uuid);
      if (!joined) throw new Error(`join: no dataset handle after joining ${uri}`);
      await checkStore([joined]);
      return toRef(joined);
    },

    /**
     * Follows the perspective's sync state. Listens before reading the current state — the SDK
     * sends the new watch ahead of the read — so a change landing during the read is not lost.
     */
    whenSynced(id) {
      return new Promise<void>((resolve, reject) => {
        const finish = (error?: unknown) => {
          release();
          if (error) reject(error instanceof Error ? error : new Error('The space did not sync', { cause: error }));
          else resolve();
        };
        const settle = (state: string | null | undefined) => {
          if (state === PerspectiveState.Synced || state === PerspectiveState.Private) finish();
          else if (state === PerspectiveState.LinkLanguageFailedToInstall) {
            finish(new Error('The space’s sync language could not be installed, so it cannot sync.'));
          }
        };
        const release = client.on('sync-state-change', ({ state }) => settle(state), { perspective: id });
        client.perspective
          .byUUID(id)
          .then((p) => (p ? settle(p.state) : finish(new Error(`whenSynced: no dataset with id ${id}`))), finish);
      });
    },

    async members(id) {
      return client.neighbourhood.otherAgents(id);
    },

    async status(id) {
      const { uuid, state, ...rest } = await client.perspective.status(id);
      return { id: uuid, state: syncStateOf(state), ...rest };
    },

    /** A refusal (the executor answers 403, or 404 to an agent that may not see the log) is null. */
    async languageLog(id, options) {
      try {
        return await client.perspective.languageLog(id, options);
      } catch (error) {
        const status = rpcStatus(error);
        if (status === 403 || status === 404) return null;
        throw error;
      }
    },

    /**
     * Announces how each value of the SDK's perspective list differs from the one before. The SDK
     * keeps that list current from the executor's events and reads it again after a reconnect, so what
     * changed while the socket was down is announced too. A rename into or out of the executor's own
     * bookkeeping is a removal or an addition, as `list` sees it.
     */
    subscribe(handlers: DatasetChangeHandlers) {
      const live = client.perspective.all();
      /**
       * One perspective of a value, its own fields copied the moment it was seen: the SDK changes
       * its proxies in place, so a later read would see a later state. `owners` is kept beside the
       * ref rather than folded into it — the filter it feeds needs the agent's DID, which is read
       * after the baseline is seen.
       */
      interface Seen {
        owners: string[] | null;
        ref: DatasetRef;
      }
      const snapshotOf = (perspectives: PerspectiveProxy[] | undefined): Seen[] | undefined =>
        perspectives
          ?.filter((p) => !isBackendBookkeeping(p))
          .map((p) => ({ owners: p.owners ? [...p.owners] : null, ref: toRef(p) }));
      /** The datasets of the last value, as refs: they keep what was shown, while the SDK changes its proxies in place. */
      let previous: Map<string, DatasetRef> | undefined;
      /** The snapshot `previous` was compared from, so a late DID answer can re-run the filter over it. */
      let lastSeen: Seen[] | undefined;
      let release: (() => void) | undefined;
      let released = false;
      /**
       * `returned` ids this subscription already announced removed. `returned` is every caller's
       * to hold, so announcing cannot spend it — one subscription's removal is still owed to each
       * other subscription that never announced it.
       */
      const reconciled = new Set<string>();
      /** The re-filter a landing DID owes this subscription — registered once a baseline is followed. */
      let didLanded: (() => void) | undefined;

      function compare(seen: Seen[] | undefined): void {
        if (!seen) return;
        lastSeen = seen;
        const before = previous;
        const now = new Map(seen.filter((e) => isOwnPerspective(e.owners, ownDid)).map((e) => [e.ref.id, e.ref]));
        previous = now;
        if (!before) return;
        for (const id of before.keys())
          if (!now.has(id)) {
            // A removal already announced is no longer one `reconcileDelivered` owes the caller.
            reconciled.add(id);
            // A handler may unsubscribe inside its own call: nothing further is dispatched then.
            if (released) return;
            handlers.onRemoved?.(id);
          }
        for (const [id, ref] of now) {
          const was = before.get(id);
          if (!was) {
            // Back in view: being hidden again would be a removal this subscription is owed afresh.
            reconciled.delete(id);
            if (released) return;
            handlers.onAdded?.(ref);
          } else if (was.name !== ref.name || was.sharedUri !== ref.sharedUri || was.syncState !== ref.syncState) {
            if (released) return;
            handlers.onUpdated?.(ref);
          }
        }
      }

      /**
       * Refs `list` already handed out that `previous` does not hold: a caller keeps them, so each
       * is announced removed — apart from ids `shown` names, which a compare just announced, and
       * ids `reconciled` names, which were announced before.
       */
      function reconcileDelivered(shown: ReadonlySet<string>): void {
        for (const ref of returned.values()) {
          if (!shown.has(ref.id) && !previous?.has(ref.id) && !reconciled.has(ref.id)) {
            reconciled.add(ref.id);
            if (released) return;
            handlers.onRemoved?.(ref.id);
          }
        }
      }

      function follow(baseline: PerspectiveProxy[]): void {
        if (released) return;
        // The owners filter needs the agent's DID: seeding `previous` before it is known would hold
        // a hosted user's perspective as ours. What the proxies say is copied at once; only the
        // filtering waits, and values heard meanwhile are replayed in order once it can run — or
        // once the wait runs out, after which the comparisons announce what the unfiltered view
        // loses the moment the DID lands.
        const seeded = snapshotOf(baseline);
        let settled = false;
        const queued: (Seen[] | undefined)[] = [];
        release = live.subscribe(({ value }) => {
          const seen = snapshotOf(value);
          if (settled) compare(seen);
          else queued.push(seen);
        });
        didLanded = () => {
          // The DID landed after this subscription began unfiltered: re-run the filter over what
          // was last seen and reconcile what a `list` caller holds — without it the newly-excluded
          // refs stay visible until the next perspective snapshot happens along.
          if (released || !settled) return;
          const shown = new Set(previous?.keys() ?? []);
          compare(lastSeen);
          reconcileDelivered(shown);
        };
        ownDidListeners.add(didLanded);
        const begin = () => {
          if (released) return;
          const shown = new Set(previous?.keys() ?? []);
          compare(seeded);
          // Refs a `list` returned before the filter could run, now dropped by it (or gone since):
          // their removals were never compared, so they are reconciled here.
          reconcileDelivered(shown);
          settled = true;
          // A handler may unsubscribe while its own event is on the stack: stop the replay then.
          for (const seen of queued) {
            if (released) break;
            compare(seen);
          }
          // Replayed, they are the live callback's to forget: the array it still closes over holds
          // no more snapshots of a startup long past.
          queued.length = 0;
        };
        void ownDidWithin(OWN_DID_WAIT_MS).then((outcome) => {
          if (outcome === 'settled') {
            begin();
            return;
          }
          // The identity answer is too slow to wait on: run unfiltered until it lands. The read
          // under way — or a later retry a `list` makes — tells `ownDidListeners` when it answers,
          // and `didLanded` above reconciles; a late failure reconciles nothing, hiding nothing.
          begin();
          void readOwnDid();
        });
      }

      const held = live.getSnapshot().value;
      // With no list held, the baseline is the answer to the read in flight, which a `list` made now
      // gets too. An event during that read makes the SDK read again, and only the later answer shows
      // the change: taken as the baseline, it would hide the change from a caller holding the first.
      if (held) follow(held);
      // A failed read is the caller's to report, from its own `list`, which then published nothing:
      // the baseline is empty, so the first list the SDK reads after it is announced in full.
      else void live.then(follow, () => follow([]));

      return () => {
        released = true;
        if (didLanded) ownDidListeners.delete(didLanded);
        release?.();
      };
    },
  };
}

export interface Ad4mAgentSessionOptions {
  /**
   * The connector already read `agent.status` and found the agent unlocked, before the port existed.
   *
   * The web connector (`apps/we-web/src/platform/hostedConnector.ts`) hands the app its client only
   * after reading `agent.status` and finding it initialised and unlocked, so the shell's own first `status()` asked the executor a
   * question the connection had just answered. With this set, that first answer is the one the
   * connection got; every later `status()` asks the executor, so a lock afterwards is still seen.
   */
  unlockedAtConnect?: boolean;
  /**
   * Resolves once the host's first screen is up — `BackendPortsContext.afterFirstScreen`. The
   * file-storage install found needed on a plain `status()` waits for it: an upload is never the
   * first thing on screen, and the install's reads would otherwise sit beside the first page. On
   * `signIn`/`signUp` it is still awaited at once, as before.
   */
  afterFirstScreen?: () => Promise<void>;
}

export function createAd4mAgentSession(
  backendClient: unknown,
  options: Ad4mAgentSessionOptions = {},
): AgentSessionPort {
  const client = backendClient as Ad4mClient;
  let knownUnlocked = !!options.unlockedAtConnect;

  /**
   * The file-storage language is installed lazily, on the first unlocked session — see
   * `ensureFileStorageLanguage`. Best-effort: a failure here (no peers yet, network still
   * settling) must not block login, and the next unlocked session retries, so the flag is only
   * latched on success.
   */
  let fileStorageReady = false;

  /*
    Calls waiting out a timed-out generate/unlock. One listener for the port's lifetime rather than
    one per call: every call needs it, so there is nothing to gain from detaching between calls.

    The event is the signal, not `agent.status()`: status reports unlocked the moment the wallet
    opens, before Holochain and the languages are up, and the executor only publishes this event at
    the end of the handler. Polling status would carry on into a session that is not ready.
  */
  const settleWaiters = new Set<() => void>();
  client.on('agent-status-changed', ({ agent: status }) => {
    if (!status?.isUnlocked) return;
    for (const settle of [...settleWaiters]) settle();
  });

  /**
   * Run a generate/unlock, and wait for the executor to finish it when the reply times out.
   *
   * The waiter is registered before the call: the event lands whenever the executor finishes, which
   * can be after the reply was abandoned but before this code would otherwise be listening. A refusal
   * (wrong password, an agent that already exists) is rethrown as it came.
   */
  async function settleSessionCall(call: () => Promise<unknown>): Promise<void> {
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => (settle = resolve));
    settleWaiters.add(settle);
    try {
      await call();
    } catch (err) {
      if (rpcStatus(err) !== 408) throw err;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const expired = new Promise<'expired'>((resolve) => {
        timer = setTimeout(() => resolve('expired'), SESSION_SETTLE_MS);
      });
      const outcome = await Promise.race([settled.then(() => 'settled' as const), expired]);
      clearTimeout(timer);
      if (outcome === 'expired') throw new SessionTimeoutError(err instanceof Error ? err.message : String(err));
    } finally {
      settleWaiters.delete(settle);
    }
  }

  async function ensureFileStorage(): Promise<void> {
    if (fileStorageReady) return;
    try {
      await ensureFileStorageLanguage(client);
      fileStorageReady = true;
    } catch (error) {
      console.warn('AD4M: could not install the file-storage language', error);
    }
  }

  /** The install a plain `status()` finds needed, after the first screen — see `afterFirstScreen`. */
  function ensureFileStorageLater(): void {
    const later = options.afterFirstScreen?.() ?? Promise.resolve();
    void later.then(ensureFileStorage, ensureFileStorage);
  }

  /** What `signIn` or `signUp` was given, held for `signOut` — and only here, never in the shell. */
  let passphrase = '';

  return {
    async status() {
      if (knownUnlocked) {
        knownUnlocked = false;
        ensureFileStorageLater();
        return { hasAgent: true, unlocked: true };
      }
      const status = await client.agent.status();
      // Covers the boot path where the executor was left running and the agent is already
      // unlocked — neither signUp() nor signIn() is called in that case.
      if (status.isUnlocked) ensureFileStorageLater();
      return { hasAgent: !!status.did, unlocked: !!status.isUnlocked };
    },

    /**
     * `agent.generate` returns an already-unlocked status, so there is no unlock step after it —
     * the executor holds the freshly derived keys in memory. Holochain is started as part of the
     * same call, matching what `unlock(password, true)` does on the returning-agent path.
     *
     * The executor refuses to generate over an agent already made, with 409: translated here, and
     * nowhere above, into the contract's `AgentExistsError`.
     */
    async signUp(credentials) {
      try {
        await settleSessionCall(() => client.agent.generate(credentials.password));
      } catch (err) {
        if (rpcStatus(err) === 409) throw new AgentExistsError(err instanceof Error ? err.message : String(err));
        throw err;
      }
      passphrase = credentials.password;
      await ensureFileStorage();
    },

    /** A wrong passphrase, and nothing else, becomes the contract's `CredentialsRefusedError`. */
    async signIn(credentials) {
      try {
        await settleSessionCall(() => client.agent.unlock(credentials.password, true));
      } catch (err) {
        if (err instanceof Error && err.message.includes(WRONG_PASSPHRASE)) {
          throw new CredentialsRefusedError(err.message);
        }
        throw err;
      }
      passphrase = credentials.password;
      await ensureFileStorage();
    },

    /**
     * The executor locks only with the passphrase, so this keeps the one it was signed in with.
     *
     * Never with anything else: `lock` re-encrypts the wallet's in-memory keys under whatever it is
     * given, so a wrong passphrase silently re-keys the running agent, and the real one then fails
     * to decrypt it (`aead::Error`) until the executor restarts. A session already open when the
     * port was made — after a reload — has no passphrase here, so this answers false and the shell
     * ends the session another way.
     */
    async signOut() {
      if (!passphrase) return false;
      await client.agent.lock(passphrase);
      passphrase = '';
      return true;
    },

    /**
     * The raw agent spread under a neutral `id` — `did` stays present because it IS the id in
     * this backend, and template-facing vocabulary (`$me.did`) reads it.
     */
    async me() {
      const agent = await client.agent.me();
      return { ...(agent as unknown as Record<string, unknown>), id: agent.did };
    },
  };
}
