/**
 * The shape of a host contract: a named, versioned contract for the host state and actions a
 * template reaches beyond records, queries and declared operations.
 *
 * Plain JSON on purpose. The contracts are what a second host implements, in whatever language it is
 * written in, so their definitions are data a generator can print as a language-neutral listing
 * (`docs/spec/host-contracts/`) rather than TypeScript another host would have to read.
 */

/** One argument an action takes, in order. */
export interface ContractArg {
  name: string;
  /** The value's shape, written as a type expression: `string`, `boolean`, `{ push?: boolean }`. */
  type: string;
  optional?: boolean;
}

export interface ContractMember {
  /**
   * The name a template writes: the contract's namespace and the member, as in
   * `{ $: 'navigation.params.id' }` or `{ $invoke: 'navigation.navigate' }`. A name in the bag, and
   * nothing more: which of the host's own stores holds the value behind it is the host's business,
   * and a host may move it between them without a template noticing.
   */
  path: string;
  /** `state` is read in expressions; `action` is called through `$invoke`. */
  kind: 'state' | 'action';
  /**
   * The capability group that grants it. A contract says what a host provides; the group still says
   * whether a given template may have it, exactly as for a member outside every contract.
   */
  group: string;
  /** State: what the value is, as a type expression. */
  shape?: string;
  /** Action: its arguments. A template-tier call passes only these; anything beyond is dropped. */
  args?: ContractArg[];
  /** State: what it holds. Action: what it does. */
  description: string;
  /** Action: safe to run with nobody asking — it changes only what this person is looking at. */
  ambient?: boolean;
  /** The change events that announce this state changing, or that this action may cause. */
  events: string[];
  /**
   * State: how soon a change reaches it, as two minimums. A host MAY be fresher than either; neither
   * is ever a promise that a value stays old. Absent, the contract promises no timing for it, and
   * actions have none. See `docs/spec/host-contracts/README.md`, "Freshness".
   */
  freshness?: ContractFreshness;
  /**
   * State: the host answers it later than a template first draws, so its status (`<name>Status`)
   * reads `loading` until it has, and again while the space on screen changes. Absent, the host
   * answers it at once and its status is always `ready`. Every state member has a status either way.
   * See `docs/spec/host-contracts/README.md`, "Read status".
   */
  loads?: true;
  /**
   * The section of the family's specs that defines what this member holds or does, as a path under
   * `docs/spec` with its anchor (`workflows/moves.md#asking-for-a-move`). Set on every member of a
   * contract over data another spec defines; a host provides the member by implementing that section.
   * See `docs/spec/host-contracts/README.md`, "Members".
   */
  definedBy?: string;
}

/** How soon a change reaches a state member: the person's own change, and somebody else's. */
export interface ContractFreshness {
  /**
   * This person's own change. `held`: readable in the same update as the call that made it, from
   * what the host already holds, before the backend has answered anything. `landed`: readable once
   * the write has landed.
   */
  own: 'held' | 'landed';
  /**
   * Somebody else's change. `live`: it arrives with nobody here doing anything, as soon as the
   * backend tells the host. `on-visit`: it arrives at the latest when its subject next comes on
   * screen.
   */
  peers: 'live' | 'on-visit';
}

/** A change a template can observe: the state members that move together when it happens. */
export interface ContractEvent {
  name: string;
  /** The state members whose values this event changes. */
  changes: string[];
  description: string;
}

/**
 * An element a contract brings: one a template places by its type, drawn by the host, for what the
 * contract asks of a template that only the host can hold (sign-in's credential field, whose value
 * must never reach the template). Placing it names the contract, as writing one of its members does,
 * so a host without the contract refuses the template before drawing instead of drawing a gap.
 */
export interface ContractElement {
  /** The node `type` a template writes: `CredentialField`. */
  type: string;
  /** The props it reads, handlers included. */
  props: { name: string; description: string }[];
  description: string;
  /** The section of the contract's spec defining it, as a path under `docs/spec`. */
  definedBy?: string;
}

export interface HostContract {
  /** `navigation`, `view-state`, … — stable, and what `meta.requires` will name. */
  id: string;
  /**
   * The name its members are written under, in camelCase: `viewState.openPanel`, `spaceSettings.currentSpace`.
   * A template names a contract member by this and never by the store that implements it, so the name
   * alone says that the member travels to any host providing the contract.
   */
  namespace: string;
  /**
   * Semantic version. `0.x` while WE is the only host providing the contract: a draft, changed in
   * place with the minor raised. It freezes at `1.0.0` once a second host passes its vectors, and
   * from then minor only adds optional members, events or arguments, and removing, renaming or
   * retyping one is a new major. See `docs/spec/host-contracts/README.md`, "Versioning".
   */
  version: string;
  title: string;
  description: string;
  /**
   * The spec this contract reads data of, as a path under `docs/spec` (`workflows/README.md`): set on a
   * contract over data another spec defines, whose members each name their section. Absent, the
   * contract is its own definition.
   */
  definedBy?: string;
  members: ContractMember[];
  events: ContractEvent[];
  /** The elements it brings, if any. Adding one is a minor version, as adding a member is. */
  elements?: ContractElement[];
}
