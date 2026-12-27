/**
 * The full backend bundle a host's connector supplies — everything backend-specific the shell
 * consumes, in one typed object. The shell imports only this contract; the *app* chooses the
 * backend by returning an implementation from its `BackendConnector.ports()`.
 *
 * The surfaces here were read off what the executor-free boot suite had to mock: schema install
 * and the profile directory were the two capabilities the contract didn't yet name. With them
 * named, a complete backend is exactly: these ports plus the query adapter — and the boot suite
 * doubles as the conformance test.
 */
import type { AgentPort } from './agents';
import type { CallPort } from './call';
import type { CreditsPort } from './credits';
import type { DatasetHandle, RendererDataBindings } from './dataSource';
import type { EphemeralPort } from './ephemeral';
import type { HostPort } from './host';
import type { IdentityPort } from './identity';
import type { InterpretationPort } from './interpretation';
import type { LanguageModelPort } from './languageModel';
import type { LetterboxPort } from './letterbox';
import type { AgentSessionPort, DatasetLifecyclePort } from './lifecycle';
import type { LivePool, LivePoolTimers } from './livePool';
import type { EntityManifest } from './manifest';
import type { EntityManifestEntry } from './manifestEntry';
import type { ModelAdminPort } from './modelAdmin';
import type { PersonPort } from './persons';
import type { AgentProfileSummary, PublishProfileFields } from './profileTypes';
import type { RuntimeAdminPort } from './runtimeAdmin';
import type { ShapeStore } from './shapes';
import type { TranscriptionPort } from './transcription';
import type { WorkflowPort } from './workflows';

/**
 * Some modules' schemas were refused by the backend, and the rest were installed.
 *
 * Each module's schemas install on their own, so one module the backend refuses — a shape URI
 * another app's class already holds, say — leaves every other module, and the host's own schemas, working.
 * This rejection comes after all of them were tried, naming the modules refused and why; a module
 * not named here is installed. A refused module wrote nothing.
 */
export class ModuleSchemasRefused extends Error {
  readonly refused: readonly { moduleId: string; reason: string }[];

  constructor(refused: readonly { moduleId: string; reason: string }[]) {
    super(
      `${refused.length === 1 ? 'A module was' : `${refused.length} modules were`} refused, and the rest installed: ` +
        refused.map((r) => `${r.moduleId} (${r.reason})`).join('; '),
    );
    this.name = 'ModuleSchemasRefused';
    this.refused = refused;
  }
}

/**
 * Schema management on a dataset: installing the host's entity schemas, checking what a dataset
 * already holds, discovering foreign schemas, and compiling declared (manifest-form) entities
 * into this backend's installable representation.
 *
 * Schema payloads are opaque (`unknown`) — one backend compiles them to model classes, another
 * stores manifests directly. Only the adapter that minted a payload interprets it, the
 * same rule as `DatasetHandle`.
 */
export interface SchemaPort {
  /**
   * Install the host's root-dataset schemas — the app's configuration entities, and nothing else.
   * Idempotent.
   *
   * No module list. Agent-scoped module entities used to install here, which made the root hold the
   * agent's things as well as the app's settings; they now install into the personal space through
   * `installSpace` / `installModules`. What keeps them out of a shared space is which dataset the host
   * hands those calls, not which method it calls. See `ModuleDefinition.entities.scope`.
   */
  installRoot(dataset: DatasetHandle): Promise<void>;
  /**
   * Bring a dataset's space schemas up to date: the host's space schemas plus the given module
   * schemas, in one backend call. Idempotent, and safe on every space switch, so it must diff before
   * writing: a dataset whose schemas are current costs the call and writes nothing.
   *
   * Covers both ways a stored schema can be behind: one that changed since it was installed, and one
   * this build declares that the dataset never had at all. The second matters as much as the first —
   * a dataset predating a newly added entity can answer no query about it.
   *
   * Returns the schemas it wrote, by entity name (a backend that addresses classes by another key
   * maps each back), or an empty array — the common case — when everything stored was already
   * current. When only modules are refused, the host's schemas and every other module are in, and
   * this rejects with {@link ModuleSchemasRefused}, naming the refused modules.
   *
   * Whether to call it on a dataset that has no core schema is the caller's decision (a foreign
   * dataset must not become a WE space by accident); the port does not decide it.
   */
  installSpace(dataset: DatasetHandle, moduleSchemas: readonly unknown[]): Promise<string[]>;
  /**
   * Install only the given module schemas, for a caller that holds modules and no space (a model a
   * space made). A refused module rejects with {@link ModuleSchemasRefused} once the others are in.
   */
  installModules(dataset: DatasetHandle, moduleSchemas: readonly unknown[]): Promise<void>;
  /**
   * Ensure one schema payload is installed. Idempotent. For a dataset the space switch did not
   * register, or a model that is not one of the host's space schemas. A store never calls it for a
   * space schema on the current dataset: the switch registered it.
   */
  ensure(dataset: DatasetHandle, schema: unknown): Promise<void>;
  /** Whether the host's core space schema is installed (the "is this a WE space" check). */
  hasCoreSchema(dataset: DatasetHandle): Promise<boolean>;
  /** Whether the dataset has any schema at all (the auto-install trigger check). */
  hasAnySchema(dataset: DatasetHandle): Promise<boolean>;
  /**
   * Discover schemas foreign to the host (another app's entities synced into the dataset),
   * registering them for name-based query resolution and returning their manifest entries.
   *
   * Registering is the switch's to do: it replaces what the dataset's names resolve to, which on
   * this backend means the whole synthesised-class registry — adopted shapes' compiled classes
   * included. A caller that only needs the answer uses {@link foreignEntries}.
   */
  foreignSchemas(dataset: DatasetHandle): Promise<EntityManifestEntry[]>;
  /**
   * The read half of `foreignSchemas`: the same manifest entries, with nothing registered.
   *
   * An ask is not an adoption. Candidacy questions — what could a call in this space extract —
   * answer from the entries alone, and one asked about a dataset somebody is merely *named in* (a
   * watch for a call in another space, an export's settings) must not reach inside the dataset's
   * registry as the price of asking.
   */
  foreignEntries(dataset: DatasetHandle): Promise<EntityManifestEntry[]>;
  /**
   * Compile a declared manifest into this backend's installable schema payloads, registered for
   * name-based query resolution. Keys are entity names. `resolveExternal` resolves relation
   * targets defined outside the manifest (core vocabulary, sibling shapes) to this backend's own
   * payloads — pass through what the backend previously minted, never construct one.
   */
  declare(
    manifest: EntityManifest,
    opts: {
      moduleId: string;
      /** The author's namespace, where it is not the module subtree. See `recordIris.ts`. */
      namespace?: string;
      predicates?: Record<string, string>;
      resolveExternal?: (name: string) => unknown;
    },
  ): Record<string, unknown>;
  /**
   * The same manifest, projected onto neutral entries — every property and relation with the
   * predicate this backend actually minted for it.
   *
   * The read half of `declare`, and needed because a query's `scope` is resolved against a list of
   * entries rather than against the compiled classes: an adapter looks `via` up by name and reads
   * its predicate. A module declaring a relation and then drilling into it had no way to be in that
   * list, so the drill-down failed with "no such relation in the current dataset's model
   * manifest" — which is a true statement about a list the entity was never added to.
   *
   * A port rather than a rule the host reapplies, because an override can still rename a predicate
   * on the wire. Without one, every backend gives the IRI the Records spec derives (`recordIris.ts`):
   * a declared predicate, else the declaring type's namespace and the field's name.
   */
  entries(
    manifest: EntityManifest,
    opts: { moduleId: string; namespace?: string; predicates?: Record<string, string> },
  ): EntityManifestEntry[];
  /**
   * Compile a declared manifest and register its entities for name-based query resolution *in one
   * dataset only* — the space-shape path. A shape a space carries must resolve there and nowhere
   * else, which is exactly what module `declare` (global by design) must not do. Relation targets
   * outside the manifest resolve against what the dataset already knows (host vocabulary plus its
   * other dynamic entities). Does not install anything — pass the returned payloads to `ensure`.
   */
  declareInDataset(
    dataset: DatasetHandle,
    manifest: EntityManifest,
    opts: { moduleId: string; namespace?: string },
  ): Record<string, unknown>;
  /**
   * The interpretation hints a dataset currently stores for one entity, or null when the entity
   * has no installed schema there. Property hints are keyed by property name, as the entity
   * declares it — how a backend stores a property is its own business.
   */
  interpretationHints(dataset: DatasetHandle, entity: string): Promise<EntityHintState | null>;
  /**
   * Customize an entity's interpretation hints in one dataset — a partial update (only the keys
   * given are touched; an empty-string hint removes that hint), marking the entity's hints as
   * space-owned so schema refreshes stop reverting them. Rejects when the entity has no schema
   * installed in the dataset.
   */
  setInterpretationHints(
    dataset: DatasetHandle,
    entity: string,
    hints: { classHint?: string; propHints?: Record<string, string> },
  ): Promise<void>;
  /**
   * Reset an entity's hints in one dataset to what its declaration ships, clearing the
   * space-owned marker — after which release improvements flow again.
   */
  resetInterpretationHints(dataset: DatasetHandle, entity: string): Promise<void>;
  /**
   * Where the space keeps its own models. Optional: absent, each model is a manifest document on a
   * `Shape` record — see {@link ShapeStore}.
   */
  shapes?: ShapeStore;
}

/** A file to store, as `ProfileDirectoryPort.uploadFile` takes it. */
export interface UploadFile {
  /** The bytes, base64-encoded with no `data:` prefix. */
  base64: string;
  mimeType: string;
  name: string;
}

/** What `SchemaPort.interpretationHints` answers — one entity's stored hint state in one dataset. */
export interface EntityHintState {
  classHint?: string;
  /** Property hints keyed by property name. */
  propHints: Record<string, string>;
  /** Whether this dataset has customized the hints (they are space-owned there). */
  customized: boolean;
}

/**
 * The profile directory: read any agent's published profile, write the own profile, and store
 * binary payloads (avatars) retrievably. Backing storage is the backend's concern — an agent's
 * public dataset, a directory service, whatever the host has.
 */
export interface ProfileDirectoryPort {
  get(id: string): Promise<AgentProfileSummary>;
  publish(fields: PublishProfileFields): Promise<void>;
  /** Store a file; returns a URL the profile can reference. */
  uploadFile(file: UploadFile): Promise<string>;
}

/** What the host hands the backend to build the renderer's data bindings. */
export interface DataBindingDeps {
  currentDataset: () => DatasetHandle | null;
  currentDatasetEntities: () => EntityManifestEntry[];
  /** Reactive profile cache read — must be read inside the accessor (see `$identities`). */
  profiles: () => Array<{ did?: string }>;
  /**
   * One agent, as a read that depends on that agent alone. Preferred over scanning `profiles()`.
   *
   * `$identities.get` is called once per `$agent` row, and a transcript is hundreds of rows. Against
   * `profiles()` — one array that is rebuilt whenever anybody lands — each of those reads depends on
   * the whole cache, so a single peer resolving wakes every row in the app. A host that can answer
   * per DID supplies this and the dependency narrows to the row's own agent.
   *
   * Optional because it is an optimisation, not a capability: a host without it keeps working
   * through `profiles()`, which is what the in-memory backend and the tests do.
   */
  profileFor?: (id: string) => { did?: string } | undefined;
  fetchProfile: (id: string) => Promise<void> | void;
  ephemeral: EphemeralPort;
}

/** Host context available when the ports are constructed. */
export interface BackendPortsContext {
  /** The authenticated agent's id, read lazily (undefined until the session is usable). */
  selfId: () => string | undefined;
  /**
   * Resolves once the host's first screen is up. Best-effort setup that nothing on that screen waits
   * on — installing a language for later uploads — runs after it, so the first page has the backend
   * to itself. Absent: such setup runs at once.
   */
  afterFirstScreen?: () => Promise<void>;
  /**
   * The host's timers, which the backend's own waiting runs on — how long its pool of live reads
   * keeps a question nobody holds, and when it opens a failed one again — so a host, or a test,
   * controls that time as it does its own. Absent: the runtime's timers.
   */
  timers?: LivePoolTimers;
  /**
   * Says the connection now waits on the person in a window of its own, and which one ("Coasys ID"),
   * or `null` when it no longer does. The host shows a line naming the window and a way out, since
   * a window left behind the page leaves it with nothing else to say. Call it once the window is
   * open and clear it when the wait ends, whether it succeeded or not. Absent: nothing is shown.
   */
  waitingOnPerson?: (window: string | null) => void;
}

export interface BackendPorts {
  agentSession: AgentSessionPort;
  lifecycle: DatasetLifecyclePort;
  schemas: SchemaPort;
  profiles: ProfileDirectoryPort;
  ephemeral: EphemeralPort;
  /** Build the renderer's data bindings over host-supplied accessors. */
  dataBindings(deps: DataBindingDeps): RendererDataBindings;
  /**
   * The backend's live reads, one subscription per distinct question however many readers ask it.
   * The backend builds it, since only the backend knows its datasets and how long a question should
   * be kept; see `createLivePool`. Disposing it ends every live read, for when the backend goes.
   */
  livePool: LivePool;
  /**
   * Backend-process administration — trust, peer network, authorized apps, consent. Optional and
   * feature-detected member by member; see {@link RuntimeAdminPort}.
   */
  runtime?: RuntimeAdminPort;
  /**
   * The models the backend runs, and changing them. Optional, and feature-detected member by member;
   * see {@link ModelAdminPort}.
   */
  models?: ModelAdminPort;
  /**
   * Speech to text. Optional: a backend with no transcription model, or none at all, simply omits it
   * and anything that wanted to listen says so rather than failing silently.
   */
  transcription?: TranscriptionPort;
  /**
   * Text generation on the backend's own model. Optional on the same terms as transcription: a
   * node with no language model omits it, and anything that wanted to generate says so.
   */
  languageModel?: LanguageModelPort;
  /**
   * Agents the backend runs in a dataset, with its tools and WE's template tools. Optional: a backend that
   * cannot run one omits it, and a surface that would have handed it a request does the work
   * itself through {@link languageModel}.
   */
  agents?: AgentPort;
  /**
   * Turning what was said into typed records. Optional on the same terms as transcription — the two
   * are a pair, and a backend that can hear but not interpret is a normal thing to be.
   */
  interpretation?: InterpretationPort;
  /**
   * Rules over a record's state, and moves made under them. Optional: a backend that cannot enforce
   * rules omits it, and a surface that would have asked for agreement falls back to writing the state.
   */
  workflows?: WorkflowPort;
  /**
   * Who points at a value through one predicate — every message that mentions an agent. Optional: a
   * backend that cannot answer omits it, and a surface asking falls back to what it can read.
   */
  references?: ReferencePort;
  /**
   * Audio and video calls run by the backend. Optional: a backend without one omits it, and the call
   * module cannot build a session there.
   */
  call?: CallPort;
  /**
   * The person's identity beyond this session — passwords and passkeys, keys, devices, bots, plan.
   * Optional: absent, every part of Settings that needs it says "coming soon"; see
   * {@link IdentityPort}.
   */
  identity?: IdentityPort;
  /**
   * This computer's executor as a host, and the hosts the person is a tenant of. Optional: absent, the
   * operator and tenant views are not offered; see {@link HostPort}.
   */
  hosts?: HostPort;
  /**
   * Who a signing key speaks for. Optional: absent, every key is its own person — see
   * {@link PersonPort} and `SELF_PERSONS`.
   */
  persons?: PersonPort;
  /**
   * A key that signs work this person publishes, so another host can check who made it. Optional:
   * absent, what this person exports goes unsigned and installs elsewhere as unverified. See
   * {@link SignerPort}.
   */
  signer?: SignerPort;
  /**
   * The account a person holds with a host that charges for use, and the host turning calls down for
   * want of credits. Optional: a backend whose hosts never charge omits it, and nobody is asked for
   * credits. See {@link CreditsPort}.
   */
  credits?: CreditsPort;
  /**
   * Whether WE holds people to a space's rules here: who may write what, and who administers the
   * space. Absent, they are not held to: the rules and roles are kept and shown, and nobody is
   * refused by them. Governance belongs to the backend, so a backend says so once it enforces the
   * rules itself; until then WE refusing some people's writes would only be a rule in one app.
   *
   * What moving work needs agreement on, and records that are only ever added, are not among these.
   */
  enforcesSpaceRules?: true;
  /**
   * Bringing what an earlier version stored up to date. Optional: absent, the backend has nothing
   * stored in a form it no longer reads. See {@link RecordUpgradePort}.
   */
  recordUpgrade?: RecordUpgradePort;
  /**
   * Small messages for one person, held until they come online: what direct messages travel in.
   * Optional: absent, there are no direct messages here and Messages says so. See
   * {@link LetterboxPort}.
   */
  letterbox?: LetterboxPort;
}

/** What a dataset holds in an earlier form: what an upgrade would change, or did. */
export interface RecordUpgrade {
  /** Records not found by their type until they are upgraded. */
  records: number;
  /** The space's own models kept in the earlier form. */
  types: number;
  /** Models in the earlier form that other software has changed since, which are left as they are. */
  changedElsewhere: number;
  /** Records marked with a type nothing in the dataset declares, which are left as they are. */
  unknown: number;
  /** Of `records`, those that will answer with a later time, or another author, than they did. */
  misdated: number;
}

/**
 * Upgrades one dataset's stored records, for all who share it: what it writes syncs like any other
 * write. Safe to run again, when it finds only what is still in the earlier form.
 */
export interface RecordUpgradePort {
  /** What there is to upgrade. Writes nothing. */
  check(dataset: DatasetHandle): Promise<RecordUpgrade>;
  /** Upgrade it, answering what was changed. */
  run(dataset: DatasetHandle): Promise<RecordUpgrade>;
}

/**
 * Signs bytes with a key the backend holds for the person: Ed25519, named as a `did:key`, so a host
 * on any backend can check the signature with no more than the bytes, the key and Web Crypto.
 *
 * A port of its own rather than a member of {@link IdentityPort}: signing needs a key, not an
 * identity a person manages, and a backend that holds a key but manages no accounts should not have
 * to stand up the identity screens' port to lend it. The key need not be the one records carry as
 * their `author`; who a signing key speaks for is the person port's question.
 */
export interface SignerPort {
  /**
   * `digest: 'sha-256'` when the key signs the SHA-256 of `bytes` rather than `bytes` themselves,
   * as an agent key that hashes every message before signing does. A checker hashes the same way.
   */
  sign(bytes: Uint8Array): Promise<{ key: string; signature: Uint8Array; digest?: 'sha-256' }>;
}

/**
 * The records that hold one value through one relation, newest first.
 *
 * The question a query cannot ask: "which messages mention this agent" is a relation whose target
 * is a DID rather than a record, so "has a linked record matching…" has nothing to match against.
 * Asked from the target's end it is one lookup on a store indexed by link, however many messages the
 * space holds — which is what makes a mentions inbox affordable rather than a scan.
 *
 * The relation is named as the holding entity declares it (`{ relation: 'mentions' }`), with
 * `entity` where the name alone does not decide — never by how a backend stores it.
 */
export interface ReferencePort {
  referrers(
    dataset: DatasetHandle,
    relation: { relation: string; entity?: string },
    target: string,
    opts?: { limit?: number },
  ): Promise<Referrer[]>;
}

/**
 * Why a reference is shown with its author unconfirmed.
 *
 * - `cantCheck`: the key that signed it belongs to a person whose key log this backend cannot read
 *   yet, so it cannot say the key was allowed to speak for them.
 * - `flagged`: the key spoke for its person when it signed, but the reference reached the space
 *   after that device was removed.
 *
 * A reference whose author holds is not marked; one whose signature or key is refused is not shown.
 */
export type AuthorVerdict = 'cantCheck' | 'flagged';

/** One record holding a value: who made the reference, when, and whether the author is confirmed. */
export interface Referrer {
  id: string;
  /** The key that signed the reference — the device; see `PersonPort` for the person. */
  author: string;
  at: string;
  /** Present only when the author is not confirmed; see {@link AuthorVerdict}. */
  verdict?: AuthorVerdict;
}
