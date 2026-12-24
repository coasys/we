/**
 * The spec map: the spec structure we propose, not the one there is. A small neutral core both WE and
 * AD4M implement, shared specs an implementation may claim, and each project's own ring, down to the
 * contracts other code implements. It is a claim, so every card says what would change to get there.
 *
 * A card that is a spec today names it (`today`, by its family's key: `we:records`), and takes its
 * title, link, icon and examples from the family's own `family.json`. Coasys's chapters not named here
 * are drawn in AD4M's ring as they are, with the lines between them that the family's data gives.
 */

/** What would change about a card, to reach the structure proposed. */
export type Change =
  | 'unchanged'
  | 'narrow'
  | 'adopt'
  | 'moves'
  | 'binding'
  | 'state'
  | 'write'
  | 'become-bridges'
  | 'run-bridges'
  | 'drafting'
  | 'split'
  | 'split-we'
  | 'specify';

/** Each change as the panel names it. */
export const CHANGES: Record<Change, string> = {
  unchanged: 'Unchanged',
  narrow: 'To narrow',
  adopt: 'For AD4M to adopt',
  moves: 'Moves out of the core',
  binding: 'To become a binding',
  state: 'To say what it implements',
  write: 'To write',
  'become-bridges': 'To become bridges',
  'run-bridges': 'To run bridges',
  drafting: 'In draft, not built',
  split: 'To split out of Subject Classes',
  'split-we': "To split out of WE's spec",
  specify: 'In use; to write as a spec',
};

export interface ProposedCard {
  key: string;
  /** The spec it is today, by the family's key: its title, link, icon and examples. */
  today?: string;
  /** For a card that is not a spec today. */
  title?: string;
  icon?: string;
  url?: string;
  kind: 'spec';
  change: Change;
  /** What it is, in the structure proposed. */
  role: string;
  /** What changes, and why. */
  why?: string;
  /**
   * Whose examples the panel shows, by the family's key: absent, the card's own spec's; null, none.
   * A neutral card shows none, since today's examples are written in WE's forms, which move to WE's cards.
   */
  examplesOf?: string | null;
  /** For one of WE's own cards: what carries it out with each backend, AD4M's mechanism included. */
  backends?: string;
  /** What implements it, which the map does not draw: one implementation of many is never a card. */
  instances?: string;
  /** For a contract: its parts, which are not specs of their own and so not cards. */
  parts?: string;
}

export interface ProposedLine {
  from: string;
  to: string;
  kind: 'builds-on' | 'implements' | 'uses';
  note: string;
}

/**
 * A box of cards: its rows top down, by key. `tone` colours its cards: the neutral specs, or one
 * project's. `family` brings in that family's specs the proposal does not name, each as it is, with
 * the family's own lines between them; the rows still say where each stands.
 */
export interface ProposedGroup {
  id: string;
  label: string;
  tone: 'neutral' | 'we' | 'ad4m';
  rows: string[][];
  family?: string;
}

const AD4M = 'https://github.com/coasys/ad4m/tree/dev/';
const WE = 'https://github.com/coasys/we/tree/dev/';

export const PROPOSED_CARDS: ProposedCard[] = [
  // The core: every implementation.
  {
    key: 'p:records',
    today: 'we:records',
    kind: 'spec',
    change: 'narrow',
    examplesOf: null,
    role: 'What a piece of data is: record types, fields, relations, record metadata, writes and their refusal, and how all of it reads as RDF. The one data model every implementation means the same way.',
    why: "Narrowed to what every backend would want and could meet. Ordered relations move from core to a level, since a link store keeps no order without extra links. The clearing rule stays: several stores cannot tell an empty string from no value. What is WE's own moves to WE's record type manifest: the document a record type is written in (its keys, still WE's names), and the hints WE's interface reads. It gains shared test vectors (records.json), which both projects run: without them, neither WE's record type manifest nor AD4M's Subject Classes can be checked against it.",
  },
  {
    key: 'p:query',
    today: 'we:query',
    kind: 'spec',
    change: 'adopt',
    examplesOf: 'we:query',
    role: 'How data is asked for: the query object and the where-object, by level (core, traversal, aggregates, live, provenance), with a SPARQL annex saying what each query means.',
    why: "Already levelled and tested, and the least WE-shaped of the specs: its JSON form is WE's query IR's, and could stay the neutral form. What changes is AD4M's side: its model queries speak their own dialect today, which WE's AD4M backend lowers into. AD4M speaking Query is what removes that.",
  },

  // Shared, optional: an implementation says which it supports.
  {
    key: 'p:operations',
    today: 'we:operations',
    kind: 'spec',
    change: 'narrow',
    examplesOf: null,
    role: 'Declared compound writes over records: named, parameterised, built from a closed set of steps, computing with a small expression language, run as one transaction, writing the same records with the same ids everywhere.',
    why: "Out of the core, since a backend can hold and answer records without them, and narrowed. What is WE's own moves to WE's Operations: ranks for order on a canvas, the stored connection key, the blockable category, the protected entities. AD4M's counterpart is Subject Classes' actions (constructors, setters), which may become a binding of this.",
  },
  {
    key: 'p:policy',
    today: 'we:policy',
    kind: 'spec',
    change: 'narrow',
    examplesOf: null,
    role: 'Who may write what in a dataset, as a profile of ODRL: the actors, conditions and one judgement every engine that claims it makes the same way.',
    why: "Narrowed: the choices the spec itself lists as open for the shared version move to WE's Space policy (allowing only, with a mute as an exception; actions named by record type and write; conditions by equality; the policy in force by timestamp). Two engines judging one dataset need one action vocabulary, or a mapping, and that stays here. AD4M enforces no space policy today. WE checks it inside its own client, asking before every write it makes through Ad4mModel, so it holds only while every writer runs WE: other peers accept whatever arrives. Proposed, AD4M's governance (in draft) judges every write on every replica, and implements this. AD4M's Agent Capabilities is a different thing, what an app may do for a person.",
  },
  {
    key: 'p:authorship',
    title: 'Verifiable authorship',
    icon: 'seal-check',
    kind: 'spec',
    change: 'write',
    role: 'A write can carry proof of who made it, and a reader can check the proof and say which key signed, for which person.',
    why: "New, and optional. Naming an author is core, and Records has it already. Proving it is not: a SQL backend, Solid or a bridge to another system cannot, while AD4M, Holochain and NextGraph sign every write. Lifts the signing half out of Records' provenance level.",
  },

  {
    key: 'p:workflows',
    today: 'we:workflows',
    kind: 'spec',
    change: 'narrow',
    examplesOf: null,
    role: 'States a record moves through, the moves between them, what entering a state requires, and what an engine declares about how strongly it keeps the rules.',
    why: "Narrowed: the spec already says its own JSON encoding is one engine's binding, so it moves to WE's Task flows, with WE's refusal list and approvers named by involvement records. What stays is what WE's task flows and AD4M's flows both are, and one list of refusals, or a mapping between the two.",
  },
  {
    key: 'p:bridges',
    today: 'we:bridges',
    kind: 'spec',
    change: 'moves',
    role: "How another system's data becomes records and back.",
    why: 'Out of the core: neutral in spirit, since any system can be bridged, but young, and a backend need not bridge anything.',
  },

  // WE's ring: its own extensions of the neutral specs, then the interface.
  {
    key: 'p:we:manifest',
    title: 'Record type manifest',
    icon: 'cube',
    url: `${WE}packages/backend-system/shared/src/manifest.ts`,
    kind: 'spec',
    change: 'split-we',
    examplesOf: 'we:records',
    backends:
      "With the AD4M backend, each record type is written as an AD4M subject class, so AD4M's own machinery stores and recognises its records. Proposed, the two meet in Records' RDF reading rather than in the adapter's translation. With other backends, the adapter stores record types its own way (a table, an entry type).",
    role: "WE's record types: the manifest a record type is written in (entities, abstract, interfaces), the hints WE's interface reads (display, interpretation), a space's own vocabulary properties, and WE's built-in record types.",
    why: "Today all of this sits in Records. Proposed, Records keeps what any backend means by a record type, and this is WE's binding of it, as Subject Classes is AD4M's.",
  },
  {
    key: 'p:we:query',
    title: 'Query IR',
    icon: 'brackets-curly',
    url: `${WE}packages/backend-system/shared/src/queryIRSchema.ts`,
    kind: 'spec',
    change: 'unchanged',
    examplesOf: 'we:query',
    backends:
      "With the AD4M backend, lowered into AD4M's model query today; proposed, handed over as it is, once the model query is a binding of Query. With other backends, the adapter answers it: evaluated in memory, or compiled to SQL.",
    role: "WE's query, as WE's code and templates write it: the query object, validated, with what a template's $query adds (when, dataset).",
    why: "Nearly the neutral form itself, so little moves. It is drawn so WE's side reaches Query as AD4M's does, through a card of its own.",
  },
  {
    key: 'p:we:operations',
    title: 'WE operations',
    icon: 'lightning',
    url: `${WE}docs/spec/operations/README.md`,
    kind: 'spec',
    change: 'split-we',
    examplesOf: 'we:operations',
    backends:
      "WE's runner carries out an operation with every backend, each write going through that backend's own write path, in one transaction. With the AD4M backend, the writes land as subject-class writes in one batch. Proposed, AD4M could run them itself, as subject-class actions that bind Operations.",
    role: 'What WE adds to declared operations: ranks, the order a canvas imposes on cards it holds; the stored connection key; the blockable category; and the entities no operation may write.',
    why: "Today in Operations, which every engine would have to follow. Proposed, WE's own.",
  },
  {
    key: 'p:we:policy',
    title: 'Space policy',
    icon: 'shield',
    url: `${WE}packages/app-shell/src/shared/spacePolicy.ts`,
    kind: 'spec',
    change: 'split-we',
    examplesOf: 'we:policy',
    backends:
      "Not a rival to AD4M's Governance: the form WE's interface writes policy in. With the AD4M backend, proposed, it is carried out by Governance: written into Policy's shared form, which Governance judges on every peer. Today Governance is not built, so WE judges it in its own client before each write, which holds only while every writer runs WE. With other backends, WE's shared judgement runs in the adapter, or a server enforces it.",
    role: "WE's policy: allowing only, with a mute or ban as an exception; actions named by record type and write; roles granted by records; presets; the policy in force, by timestamp. Judged by WE's one write check (policy.ts, spacePolicy.ts), which every backend asks before it writes.",
    why: "Today these are Policy's own rules, with the spec listing them as open for a shared version. Proposed, WE's, beside AD4M's Governance.",
  },
  {
    key: 'p:we:task-flows',
    title: 'Task flows',
    icon: 'kanban',
    url: `${WE}packages/backend-system/shared/src/workflows.ts`,
    kind: 'spec',
    change: 'split-we',
    examplesOf: 'we:workflows',
    backends:
      "Not a rival to AD4M's Flows: the form WE's interface writes workflows in. With the AD4M backend, carried out by AD4M's flows: the adapter's workflow port turns a task flow into an AD4M flow, whose state every replica works out from signed proposals and votes. Proposed, through Workflows' shared form instead of WE's own translation. With other backends, the adapter's workflow port keeps the state itself (in memory, or a server).",
    role: "WE's workflows: the JSON definition, approvers named by involvement records, evidence a state asks for, WE's list of refusals, and the task-state workflow a space keeps for its tasks.",
    why: "Today Workflows' own encoding, which the spec already calls one engine's binding. Proposed, WE's, beside AD4M's Flows.",
  },
  {
    key: 'p:template',
    today: 'we:template',
    kind: 'spec',
    change: 'unchanged',
    role: "WE's interface: a user interface written as data, reading through WE's query IR and writing through WE's operations.",
    instances:
      "Renderers, anything that draws a template and passes the format's renderer vectors: the app's own, and a Rust renderer in progress.",
  },
  {
    key: 'p:we:themes',
    title: 'Themes',
    icon: 'palette',
    url: `${WE}docs/architecture/theming.md`,
    kind: 'spec',
    change: 'specify',
    role: "How a WE interface looks, as data: settings, not a stylesheet. Polarity and a lightness range, a hue and fills per colour family, shape and density per family of component, how each kind of text looks. A theme names roles (a raised surface, muted text), never a component's insides, so it applies to templates it has never seen; a theme that sets one hue recolours everything.",
    why: 'Written as docs/architecture/theming.md, the theme authoring guide and a settings reference generated from the registries; no spec. Proposed, a spec beside Templates, not inside it: neither builds on the other. They meet in the role vocabulary, the names a template uses and a theme gives values to, which could become a spec both build on, as Host contracts sits between a template and its host.',
    instances:
      'The themes the built-in bundles bring (Coasys glow among them), and any a person installs or makes in the theme editor.',
  },
  {
    key: 'p:host-contracts',
    today: 'we:host-contracts',
    kind: 'spec',
    change: 'unchanged',
    role: 'The host state and actions a template relies on beyond records.',
  },
  {
    key: 'p:host-functions',
    today: 'we:host-functions',
    kind: 'spec',
    change: 'unchanged',
    role: 'The computation a host lends to template expressions, in named catalogs.',
  },

  // AD4M's ring: the chapters that change, and those that name their implementation. The rest are
  // drawn as they are.
  {
    key: 'p:coasys:07',
    today: 'coasys:07',
    kind: 'spec',
    change: 'binding',
    role: 'How records sit in an agent graph: a record type is a subject class, a record an instance of it. Plus what AD4M adds: recognising instances. In AD4M, subject classes are SHACL shapes stored in the graph (core/src/shacl).',
    instances:
      "Ad4mModel (core/src/model), AD4M's client for subject classes and the surface apps write against: it declares them and writes their instances, and asks for them through Model query. WE's AD4M backend reads and writes through it.",
    why: "Today it restates what a record type is, and holds flows too (§7.8). Proposed, Records says what a record type is once and this binds it, much of it through Records' RDF reading, since a subject class is already a SHACL shape over RDF. Flows (§7.8) and the model query (§7.9) move to chapters of their own, so this is the binding of Records and nothing more.",
  },
  {
    key: 'p:coasys:06',
    today: 'coasys:06',
    kind: 'spec',
    change: 'unchanged',
    role: "AD4M's store: signed links, provenance, SPARQL. In AD4M, the executor's perspectives (rust-executor/src/perspectives).",
    why: 'Unchanged: what the model query runs on. It answers SPARQL, a standard; Query reaches it only through Model query, which knows the record types a SPARQL store does not.',
  },
  {
    key: 'p:coasys:11',
    today: 'coasys:11',
    kind: 'spec',
    change: 'state',
    role: "AD4M's signed envelope, in its Data Integrity form. In AD4M, the executor's agent service signs what the agent writes.",
    why: 'Unchanged, and to say it implements Verifiable authorship: AD4M’s way of meeting it.',
  },
  {
    key: 'p:coasys:03',
    today: 'coasys:03',
    kind: 'spec',
    change: 'unchanged',
    role: "The device signer, held by the user agent. In AD4M, the executor's agent service (rust-executor/src/agent).",
  },
  {
    key: 'p:coasys:10',
    today: 'coasys:10',
    kind: 'spec',
    change: 'unchanged',
    role: 'Neighbourhoods: a graph shared between agents and kept in sync. In AD4M, the executor syncs a neighbourhood through its link language.',
  },

  {
    key: 'p:ad4m:model-query',
    title: 'Model query',
    icon: 'magnifying-glass',
    url: 'https://github.com/coasys/specs/blob/main/spec/07-subject-classes.md#79-query',
    kind: 'spec',
    change: 'split',
    role: "AD4M's query over subject classes: a JSON object naming a class, with a where-object (property operators, relations by some and none, author and principal), includes that nest, order, offset and keyset paging, counts, and live queries through the graph's subscribe. Answered by the executor, which compiles it to SPARQL over the store.",
    instances:
      // ui-copy-ignore: names the rust-executor source tree, as a developer reads it
      "The executor's model query engine (rust-executor/src/perspectives/model_query), and Ad4mModel's findAll, findOne, paginate, count and query (core/src/model), which send it.",
    why: "Specified today inside Subject Classes (§7.9). Proposed, a chapter of its own and a binding of Query, as Flows is of Workflows: the same query object and where-object, with what AD4M adds (author and principal, link status) as its extension, and Query's test vectors run against the executor. WE's AD4M backend then hands its queries over as they are, rather than lowering them into this dialect.",
  },
  {
    key: 'p:ad4m:flows',
    title: 'Flows',
    icon: 'arrows-split',
    kind: 'spec',
    change: 'split',
    role: "AD4M's workflows: the states a subject class's instances move through, and moves made by signed proposals and votes, which every replica works out for itself from what it holds. Built: the executor's flow engine (rust-executor/src/perspectives/flow_classes.rs, flow_context), with FlowInstance on the client.",
    why: 'Specified today inside Subject Classes (§7.8). Proposed, a chapter of its own and a binding of Workflows, as Subject Classes is of Records, so WE stops translating its workflows into flows. Governance rests on it: a rule point is bound to a flow.',
  },
  {
    key: 'p:ad4m:governance',
    title: 'Governance',
    icon: 'scales',
    kind: 'spec',
    change: 'drafting',
    role: "AD4M's governance: rule points bound to flows, DNA that only grows, membership, and an evaluator that judges every link a replica receives against the space's policies. Specified (governance spec v1), not yet built, and not yet among the Coasys chapters.",
    why: "New. What closes AD4M's policy gap: the judgement Policy defines, made by every peer rather than only by WE's client. For that, its evaluator has to read Policy's profile of ODRL as one of the policies a space can hold, rather than a rule language of its own.",
  },
  {
    key: 'p:ad4m:sdna',
    title: 'Social DNA',
    icon: 'dna',
    kind: 'spec',
    change: 'specify',
    role: "What a neighbourhood is set up with: its subject classes and flows, and, once governance is built, its rules. Installed into the neighbourhood's graph by the apps that use it, today with no package or version of its own.",
    why: "A name AD4M uses, with no chapter: what an app installs is spread over Subject Classes and its flows. Proposed, a chapter of its own, with a name and a version, so a later version of a neighbourhood's setup is recognised as an update. AD4M's counterpart of WE's Bundles, for the part AD4M holds.",
  },

  {
    key: 'p:we:bundles',
    title: 'Bundles',
    icon: 'archive',
    url: `${WE}packages/schema-system/shared/src/bundle.ts`,
    kind: 'spec',
    change: 'specify',
    examplesOf: null,
    role: 'A whole WE app as data (a "cartridge" in conversation): the record types it is about, the operations over them, the workflows they move through, and the policy a space starts with (its roles and who may do what); the app around every space, its space templates and sections; its themes; how it wants new spaces set up; and the modules it places, by name, since it cannot ship code. Installed from a seed or a file, and judged first from what its templates actually reach.',
    why: 'Built (format 2) and described in docs/architecture/apps-as-data.md, with no spec, and no policy yet. Proposed, a spec of its own, and a starting policy among what it brings: once installed, the space owns the policy, so an update to the bundle never changes the rules a community has set. A shared envelope for what both projects could install (record types, operations, workflows, policy) may come later, once those specs are shared and a community moves between the two.',
    instances:
      'The built-in bundles this repository ships (the Coasys app among them), and any a person installs from a file.',
  },
  {
    key: 'p:we:modules',
    title: 'Module contract',
    icon: 'squares-four',
    url: `${WE}packages/module-system/shared/src/module.ts`,
    kind: 'spec',
    change: 'specify',
    role: "WE's extension point for code: what a module is (a manifest: who it is, what it needs), what it contributes (components, fragments, panels, record types), and the one piece that is code, a store that holds its state and talks to the host. A template places what modules contribute; the host decides where.",
    why: 'Written as code and documented in docs/architecture/module-marketplace.md; no prose spec yet. AD4M has no counterpart, rightly: it leaves the interface to apps.',
    instances:
      'The modules this build has: the call, the feed, the globe, the graph, polls and the rest, each registered by name for a template or bundle to place.',
  },
  /*
    Where other code plugs in, on each side: contracts written as code and tests, with no prose spec
    yet. Their implementations are named in their panels, never drawn.
  */
  {
    key: 'p:we:backend',
    title: 'Backend contract',
    icon: 'plugs',
    url: `${WE}packages/backend-system/shared/src/backendPorts.ts`,
    kind: 'spec',
    change: 'become-bridges',
    role: "WE's backend contract: what any store answers to hold WE's records, answer its queries, land an operation's writes together and keep its workflows, and the rest of what WE asks of whatever it runs on (BackendPorts). Written as code and a conformance suite every backend passes (backend-system/conformance); no prose spec yet.",
    parts:
      "Records and queries: schemas (declaring record types), the record reads and writes, the live query pool. Workflows: workflows. Who people are: agentSession, identity, persons, profiles; this is where WE meets AD4M's Identity model, which the map does not draw as a line. Spaces and sharing: lifecycle (create, join and share a dataset), WE's side of what AD4M's Shared Graph Sync does. Live: ephemeral (presence, signals), call. AI: languageModel, transcription, interpretation, agents, models. Other: references, runtime.",
    why: "Each backend is hand-written today, and the AD4M one is thick: it compiles record types into AD4M subject classes and lowers every query into AD4M's own dialect. Proposed, a backend for another system is a bridge, a mapping as data and a small driver as code, so one written for WE runs in AD4M too. The AD4M backend thins as AD4M adopts the core, and how thin it gets is how far the proposal has got.",
    instances:
      'The in-memory backend, the reference the conformance suite runs against first; the AD4M backend; and spikes over SQL and Holochain.',
  },
  {
    key: 'p:ad4m:languages',
    title: 'Language interface',
    icon: 'puzzle-piece',
    url: `${AD4M}ad4m-ldk/js/src/defineLanguage.ts`,
    kind: 'spec',
    change: 'run-bridges',
    role: "AD4M's extension point: what a language implements to connect AD4M to storage, to other agents and to everything outside it (LanguageSpec, with a WIT version in docs-src/ad4m-lang.wit). Written as code; no prose spec yet.",
    why: 'Proposed, a language that runs bridge mappings, so a bridge written once, for ATProto or a database, works in AD4M and in WE alike, rather than each project connecting the same system its own way.',
    instances:
      "Link languages, which keep a neighbourhood in sync (Perspective Diff Sync among them); expression languages, which store and resolve expressions; and languages that reach other systems. AD4M's bootstrap languages are the first of them.",
  },
];

export const PROPOSED_LINES: ProposedLine[] = [
  // Among the neutral specs.
  {
    from: 'p:query',
    to: 'p:records',
    kind: 'builds-on',
    note: 'What a query asks about: record types, fields, relations and metadata.',
  },
  { from: 'p:operations', to: 'p:records', kind: 'builds-on', note: "What it writes: its steps are Records' writes." },
  {
    from: 'p:policy',
    to: 'p:records',
    kind: 'builds-on',
    note: 'What a permission governs: record types, records and the writes on them.',
  },
  {
    from: 'p:authorship',
    to: 'p:records',
    kind: 'builds-on',
    note: "What it proves: a write's author, as Records names it.",
  },
  {
    from: 'p:workflows',
    to: 'p:query',
    kind: 'builds-on',
    note: "How a state's requirements are written: Query's where-object.",
  },
  {
    from: 'p:bridges',
    to: 'p:operations',
    kind: 'builds-on',
    note: "How values are transformed and a system's actions called.",
  },
  {
    from: 'p:bridges',
    to: 'p:query',
    kind: 'builds-on',
    note: 'What a bridge answers: queries over the bridged system.',
  },

  // WE's ring.
  { from: 'p:template', to: 'p:we:query', kind: 'builds-on', note: 'How a template reads records: $query.' },
  {
    from: 'p:template',
    to: 'p:we:operations',
    kind: 'builds-on',
    note: 'How a template writes: its actions call declared operations.',
  },
  {
    from: 'p:host-contracts',
    to: 'p:template',
    kind: 'builds-on',
    note: "Who reads and calls a contract: a template's expressions and actions.",
  },
  {
    from: 'p:host-functions',
    to: 'p:template',
    kind: 'builds-on',
    note: "Where its functions are called: a template's expressions.",
  },

  {
    from: 'p:host-contracts',
    to: 'p:we:task-flows',
    kind: 'builds-on',
    note: "What the workflows contract reports and acts on: a space's workflows, where each record stands, and the moves it asks for.",
  },
  {
    from: 'p:host-functions',
    to: 'p:we:task-flows',
    kind: 'builds-on',
    note: 'What the requirements catalog reads and writes: workflow definitions, their states and requirements.',
  },
  {
    from: 'p:host-functions',
    to: 'p:we:policy',
    kind: 'builds-on',
    note: 'What the permissions catalog judges: whether a person may take an action under the space policy.',
  },

  // How each project ships a community's setup.
  {
    from: 'p:we:bundles',
    to: 'p:we:manifest',
    kind: 'builds-on',
    note: 'The record types the app is about, written as any other.',
  },
  {
    from: 'p:we:bundles',
    to: 'p:we:operations',
    kind: 'builds-on',
    note: 'The operations its templates write through (format 2 onwards).',
  },
  {
    from: 'p:we:bundles',
    to: 'p:we:task-flows',
    kind: 'builds-on',
    note: 'The workflows its records move through.',
  },
  {
    from: 'p:we:bundles',
    to: 'p:we:themes',
    kind: 'builds-on',
    note: 'The themes the app offers, its default first.',
  },
  {
    from: 'p:host-contracts',
    to: 'p:we:themes',
    kind: 'builds-on',
    note: 'The appearance contract: which theme a person sees, which are on offer, and switching between them.',
  },
  {
    from: 'p:we:bundles',
    to: 'p:we:policy',
    kind: 'builds-on',
    note: 'The policy a space starts with: its roles, and who may do what. The space owns it once installed.',
  },
  {
    from: 'p:we:bundles',
    to: 'p:template',
    kind: 'builds-on',
    note: 'What it carries that only WE reads: the app, its space templates and sections.',
  },
  {
    from: 'p:we:bundles',
    to: 'p:we:modules',
    kind: 'builds-on',
    note: 'It names the modules its templates place, and cannot ship one.',
  },
  {
    from: 'p:we:modules',
    to: 'p:template',
    kind: 'builds-on',
    note: 'What a template places: the components and fragments a module contributes.',
  },
  {
    from: 'p:we:modules',
    to: 'p:we:manifest',
    kind: 'builds-on',
    note: 'The record types a module brings, written as any other.',
  },
  {
    from: 'p:ad4m:sdna',
    to: 'p:coasys:07',
    kind: 'builds-on',
    note: 'What it holds first: subject classes.',
  },
  { from: 'p:ad4m:sdna', to: 'p:ad4m:flows', kind: 'builds-on', note: 'And the flows their instances move through.' },

  // WE's extensions, into the neutral specs.
  {
    from: 'p:we:manifest',
    to: 'p:records',
    kind: 'implements',
    note: "WE's binding of Records: its record types are records' record types, written in WE's manifest.",
  },
  { from: 'p:we:query', to: 'p:query', kind: 'implements', note: 'The query object, as WE writes it.' },
  {
    from: 'p:we:operations',
    to: 'p:operations',
    kind: 'implements',
    note: "Declared operations as the shared spec defines them, plus WE's ranks, stored keys and categories.",
  },
  {
    from: 'p:we:policy',
    to: 'p:policy',
    kind: 'implements',
    note: "The shared judgement, with WE's choices: allow only, actions by record type, roles as records.",
  },
  {
    from: 'p:we:task-flows',
    to: 'p:workflows',
    kind: 'implements',
    note: "WE's binding of Workflows: its JSON definition, involvement-named approvers and refusals.",
  },

  // AD4M's ring, into the neutral specs.
  {
    from: 'p:coasys:07',
    to: 'p:operations',
    kind: 'implements',
    note: "Proposed: a subject class's actions (constructors, setters) as a binding of declared operations.",
  },
  {
    from: 'p:coasys:07',
    to: 'p:records',
    kind: 'implements',
    note: 'A record type is a subject class, a record an instance of it: the binding, largely through Records’ RDF reading.',
  },
  {
    from: 'p:ad4m:model-query',
    to: 'p:query',
    kind: 'implements',
    note: "Proposed: a binding of Query. Asking for a class's instances with Query's query object and where-object, extended with author, principal and link status, rather than in a dialect of its own. Compiled to SPARQL over the store, as Query's SPARQL annex defines it.",
  },
  {
    from: 'p:ad4m:model-query',
    to: 'p:coasys:07',
    kind: 'builds-on',
    note: 'What it asks for: the instances of subject classes, through their properties and relations.',
  },
  {
    from: 'p:ad4m:model-query',
    to: 'p:coasys:06',
    kind: 'builds-on',
    note: "Where it runs: compiled to SPARQL over the store, and kept live through the store's subscribe.",
  },
  {
    from: 'p:ad4m:flows',
    to: 'p:ad4m:model-query',
    kind: 'builds-on',
    note: "Who may vote on a move: a role's fromRole is a model query.",
  },
  {
    from: 'p:coasys:11',
    to: 'p:authorship',
    kind: 'implements',
    note: "AD4M's way of proving authorship: a signed envelope in Data Integrity form.",
  },

  // WE's backend contract.
  {
    from: 'p:we:backend',
    to: 'p:we:manifest',
    kind: 'implements',
    note: 'Holds records of the record types it is given, as Records defines them.',
  },
  { from: 'p:we:backend', to: 'p:we:query', kind: 'implements', note: 'Answers queries, at the levels it claims.' },
  {
    from: 'p:we:backend',
    to: 'p:bridges',
    kind: 'implements',
    note: "Proposed: an adapter to another system is a bridge, run by WE's runner.",
  },

  {
    from: 'p:we:backend',
    to: 'p:we:policy',
    kind: 'implements',
    note: "Proposed: a backend that judges policy itself says so, and carries it out: AD4M's through Governance on every peer, a server's on the server. A backend that cannot leaves it to WE's write check, which runs above it, as every backend does today.",
  },
  {
    from: 'p:we:backend',
    to: 'p:we:operations',
    kind: 'implements',
    note: "Gives each declared operation the one transaction its writes land in, together or not at all. WE's runner (entities/src/operations) runs the operation itself, above any backend.",
  },
  {
    from: 'p:we:backend',
    to: 'p:we:task-flows',
    kind: 'implements',
    note: "Runs workflows through each adapter's workflow port. On AD4M, translated into AD4M's own flows.",
  },

  // AD4M's governance, in draft.
  {
    from: 'p:ad4m:governance',
    to: 'p:policy',
    kind: 'implements',
    note: "Proposed: every replica judges each write under the space's policy, read as Policy defines it.",
  },
  {
    from: 'p:ad4m:governance',
    to: 'p:ad4m:flows',
    kind: 'builds-on',
    note: 'A rule point is bound to a flow: a change to the DNA is made by moving through it.',
  },

  // AD4M's flows, split out of Subject Classes.
  {
    from: 'p:ad4m:flows',
    to: 'p:workflows',
    kind: 'implements',
    note: 'Proposed: a binding of Workflows. States, moves and approvals as Workflows defines them, with votes as how AD4M agrees a move.',
  },
  {
    from: 'p:ad4m:flows',
    to: 'p:coasys:07',
    kind: 'builds-on',
    note: "What moves through a flow: a subject class's instances.",
  },
  {
    from: 'p:ad4m:governance',
    to: 'p:coasys:10',
    kind: 'builds-on',
    note: 'What it judges: the links a replica receives from the others in a neighbourhood.',
  },

  // AD4M's language interface.
  {
    from: 'p:ad4m:languages',
    to: 'p:bridges',
    kind: 'implements',
    note: 'Proposed: a language that runs bridge mappings, so the same bridge runs in AD4M and in WE.',
  },
  {
    from: 'p:ad4m:languages',
    to: 'p:coasys:10',
    kind: 'implements',
    note: 'A neighbourhood is kept in sync through its link language.',
  },
];

/** Bands top to bottom, each one box or two side by side. */
export const PROPOSED_ARRANGEMENT: ProposedGroup[][] = [
  [{ id: 'core', label: 'Core: every implementation', tone: 'neutral', rows: [['p:records'], ['p:query']] }],
  [
    {
      id: 'shared',
      label: 'Shared, optional: an implementation says which it supports',
      tone: 'neutral',
      rows: [
        ['p:operations', 'p:policy', 'p:authorship'],
        ['p:workflows', 'p:bridges'],
      ],
    },
  ],
  [
    {
      id: 'we',
      label: 'WE: its extensions of the shared specs, and the interface',
      tone: 'we',
      rows: [
        ['p:we:manifest', 'p:we:query'],
        ['p:we:operations', 'p:we:policy', 'p:we:task-flows'],
        ['p:template', 'p:we:themes'],
        ['p:host-functions', 'p:host-contracts'],
        ['p:we:modules'],
        ['p:we:bundles', 'p:we:backend'],
      ],
    },
    {
      id: 'ad4m',
      label: 'AD4M: its extensions of the shared specs, agents and network',
      tone: 'ad4m',
      family: 'coasys',
      rows: [
        ['p:coasys:01'],
        ['p:coasys:02', 'p:coasys:04', 'p:coasys:05'],
        ['p:coasys:03', 'p:coasys:08', 'p:coasys:11'],
        ['p:coasys:06', 'p:coasys:09'],
        ['p:coasys:07', 'p:coasys:10'],
        ['p:ad4m:model-query', 'p:ad4m:languages'],
        ['p:ad4m:flows'],
        ['p:ad4m:governance', 'p:ad4m:sdna'],
      ],
    },
  ],
];
