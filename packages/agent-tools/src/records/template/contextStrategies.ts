/**
 * contextStrategies — what the template editor's model is told about WE, three ways.
 *
 * The generated schema reference is ~87K tokens, and every request sends all of it. That is right
 * for a large model with prompt caching and possibly wrong for a small one, and which of those holds
 * is a question for measurement (see `eval/`), not argument. These are the candidates, built as pure
 * functions over the same generated text, so they differ only in how the text is delivered:
 *
 * - **full** — the whole reference in the system prompt. What the editor ships.
 * - **sections** — a core in the system prompt and the rest behind one tool per section, the model
 *   loading what it decides it needs. Josh's split from #196: his core, his tool names, his grouping,
 *   applied to the reference as it is today.
 * - **lookup** — a larger core (the expression grammar and design-system props, which almost every
 *   edit needs), the entries the request already implicates preselected into the prompt, and one
 *   tool that fetches individual components, stores or sections by name rather than whole sections.
 *
 * Splitting the generated text at run time, rather than generating the pieces, keeps one artifact:
 * a strategy cannot drift from the reference it is cut from, and nothing ships for an experiment.
 */
import type { ConversationTool, ConversationToolCall } from '@we/backend-shared';
import type { SchemaNode } from '@we/schema-shared';

export type ContextStrategyId = 'full' | 'sections' | 'lookup';

export const CONTEXT_STRATEGIES: ContextStrategyId[] = ['full', 'sections', 'lookup'];

export interface PreparedContext {
  system: string;
  tools: ConversationTool[];
  resolveTool?: (call: ConversationToolCall) => string | undefined;
}

export interface ReferenceSection {
  /** The `## ` heading, without the hashes. */
  title: string;
  /** The section's whole text, heading included. */
  text: string;
}

/**
 * The reference, cut at its `## ` headings.
 *
 * Every line lands in exactly one section, in order, so joining the texts gives the reference back.
 * Text before the first heading, if any, is a section with an empty title.
 */
export function splitReference(reference: string): ReferenceSection[] {
  const sections: ReferenceSection[] = [];
  let current: { title: string; lines: string[] } = { title: '', lines: [] };
  for (const line of reference.split('\n')) {
    if (line.startsWith('## ')) {
      if (current.lines.length) sections.push({ title: current.title, text: current.lines.join('\n') });
      current = { title: line.slice(3).trim(), lines: [] };
    }
    current.lines.push(line);
  }
  sections.push({ title: current.title, text: current.lines.join('\n') });
  return sections;
}

/** The reference's sections by title, failing loudly on one that has been renamed. */
function sectionsByTitle(reference: string) {
  const byTitle = new Map(splitReference(reference).map((s) => [s.title, s.text]));
  return (title: string): string => {
    const text = byTitle.get(title);
    if (text === undefined) {
      throw new Error(`The schema reference has no section "${title}" — contextStrategies needs updating`);
    }
    return text;
  };
}

/*
  Core, not behind a tool — including the one that explains `$defs` and `$ref`.

  Every template sent to a model is compacted first, so a `$ref` node is not an advanced topic a
  request might happen to raise: it is in the first screen of the document, and a model that had to
  fetch the explanation would be reading a tree it cannot interpret until it thought to ask.
*/
const CORE_TITLES = [
  'Schema Structure',
  "A route, $views, a view slot or a record's page",
  'Shapes the template says once: $defs and $ref',
  'Rules & Best Practices',
  'Schema Validation',
  'Routing Structure',
  'Block & Entity Models',
  'Design Tokens',
];

/** Josh's sections, by tool name. Feature Modules postdates #196 and gets a tool of its own. */
const SECTION_TOOLS: { name: string; summary: string; titles: string[] }[] = [
  {
    name: 'we_stores_reference',
    summary: 'Store members, computed state, actions, and access patterns',
    titles: ['Stores'],
  },
  {
    name: 'we_schema_operators',
    summary: 'The expression language, handlers, queries, local state, block-level structures and view slots',
    titles: [
      'Prop-level Dynamic Logic & Expressions',
      'Block-level Dynamic Structures',
      'View slots: parts of a space another view can take',
    ],
  },
  {
    name: 'we_component_registry',
    summary: 'Primitive and component tags with props, slots, and descriptions',
    titles: ['Component Registry'],
  },
  {
    name: 'we_common_patterns',
    summary: 'Ready-made layout and form template recipes',
    titles: ['Page Recipes (read these first)', 'Common Patterns (copy these shapes)'],
  },
  {
    name: 'we_design_props',
    summary: 'Design system property tables inherited by all primitives',
    titles: ['Design System Props'],
  },
  {
    name: 'we_plugin_registries',
    summary: 'Plugin catalogues and named-plugin configuration options',
    titles: ['Component Plugin Registries'],
  },
  { name: 'we_store_patterns', summary: 'Store creation and usage patterns', titles: ['Store Usage Patterns'] },
  { name: 'we_panels', summary: 'Panel types, configuration, and section layout', titles: ['Panels'] },
  {
    name: 'we_operations',
    summary: 'Declared operations: the writes a template invokes as ops.<namespace>.<name>',
    titles: ['Declared Operations'],
  },
  {
    name: 'we_feature_modules',
    summary: 'Feature modules, their stores, parts and panels',
    titles: ['Feature Modules'],
  },
];

const NO_PARAMETERS = { type: 'object', properties: {} };

/**
 * The one section too big to hand over whole.
 *
 * Every other tool returns a few thousand tokens; Stores is 31k — nearly the entire headroom this
 * strategy exists to leave free, so one call spends the budget and the model has nowhere to put the
 * answer. It is also the section that slices cleanly: a store is a named entry and a request names
 * the one or two it touches. So this tool takes names, exactly as `lookup`'s does, and the directory
 * lists what there is to ask for.
 */
const STORES_TOOL = 'we_stores_reference';

export function fullContext(preamble: string, reference: string): PreparedContext {
  return { system: preamble + reference, tools: [] };
}

export function sectionsContext(preamble: string, reference: string): PreparedContext {
  const section = sectionsByTitle(reference);
  const stores = parseEntries(section('Stores'), STORE_ENTRY, (m) => m[1]);
  const storeNames = [...stores.entries.keys()];

  const directory = [
    '## Available Context Tools',
    '',
    'The reference above is only the core. Call these tools to load the rest — each returns one section.',
    'Load the sections a change needs before writing patches; guessing a component, prop or store is the',
    'most common reason a patch fails validation.',
    '',
    ...SECTION_TOOLS.map((tool) => `- **${tool.name}** — ${tool.summary}`),
    '',
    `Stores to ask ${STORES_TOOL} for by name: ${storeNames.join(', ')}.`,
  ].join('\n');

  const texts = new Map(
    SECTION_TOOLS.filter((tool) => tool.name !== STORES_TOOL).map((tool) => [
      tool.name,
      tool.titles.map(section).join('\n\n'),
    ]),
  );

  return {
    system: preamble + [...CORE_TITLES.map(section), directory].join('\n\n'),
    tools: SECTION_TOOLS.map((tool) =>
      tool.name === STORES_TOOL
        ? {
            name: tool.name,
            description: `Load the state and actions of the stores named. ${storeNames.join(', ')}.`,
            parameters: {
              type: 'object',
              properties: {
                stores: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Contract namespaces or store names, e.g. "navigation" or "spaceStore".',
                },
              },
              required: ['stores'],
            },
          }
        : {
            name: tool.name,
            description: `Load the reference section: ${tool.summary.toLowerCase()}.`,
            parameters: NO_PARAMETERS,
          },
    ),
    resolveTool: (call) => {
      if (call.name !== STORES_TOOL) return texts.get(call.name);
      const asked = (call.arguments as { stores?: unknown }).stores;
      const found = describeEntries('store', stores, asked);
      if (!found.length) return `Name the stores you want. Stores: ${storeNames.join(', ')}`;
      return [stores.intro, ...found].join('\n\n');
    },
  };
}

/** A registry section's entries by name, and the text before the first of them. */
interface Entries {
  intro: string;
  entries: Map<string, string>;
}

/** Component entries start `- name (Kind)`, `- name — description` or a bare `- name`. */
const COMPONENT_ENTRY = /^- ([A-Za-z][\w-]*)(?: \(| —|$)/;
/**
 * Entries start with the name a template writes and what it is — `navigation (the navigation contract,
 * 1.0.0):`, `weApp.session (WE's own we://app/session contract, 0.1.0; needs WE):` — and are asked for by that name.
 */
const STORE_ENTRY = /^([a-z][\w.]*)(?: \([^)]*\))?:$/;

function parseEntries(text: string, start: RegExp, key: (match: RegExpMatchArray) => string): Entries {
  const intro: string[] = [];
  const entries = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of text.split('\n')) {
    const match = line.match(start);
    if (match) {
      current = [line];
      entries.set(key(match), current);
    } else if (/^@we\/[\w-]+:$/.test(line)) {
      // A package heading between groups of components belongs to no entry.
      current = null;
    } else if (current) {
      current.push(line);
    } else {
      intro.push(line);
    }
  }
  return {
    intro: intro.join('\n').trim(),
    entries: new Map([...entries].map(([name, lines]) => [name, lines.join('\n').trimEnd()])),
  };
}

/** Named entries out of a registry section, saying so when a name is not one. */
function describeEntries(kind: string, from: Entries, names: unknown): string[] {
  return (Array.isArray(names) ? names : []).map(String).map((name) => {
    const entry = from.entries.get(name);
    if (entry) return entry;
    const near = [...from.entries.keys()].filter((known) => known.toLowerCase().includes(name.toLowerCase()));
    return `No ${kind} named "${name}".${near.length ? ` Did you mean: ${near.slice(0, 5).join(', ')}?` : ''}`;
  });
}

const LOOKUP_CORE_TITLES = [
  ...CORE_TITLES,
  'Prop-level Dynamic Logic & Expressions',
  'Block-level Dynamic Structures',
  'Design System Props',
];

const LOOKUP_SECTIONS: Record<string, string> = {
  recipes: 'Page Recipes (read these first)',
  patterns: 'Common Patterns (copy these shapes)',
  plugins: 'Component Plugin Registries',
  panels: 'Panels',
  storePatterns: 'Store Usage Patterns',
  modules: 'Feature Modules',
  operations: 'Declared Operations',
  viewSlots: 'View slots: parts of a space another view can take',
};

/**
 * Words in a request that mean a component. A request says "button", not "we-button", so matching
 * tag names alone would preselect almost nothing a person asks for in their own words.
 */
const COMPONENT_WORDS: Record<string, string[]> = {
  button: ['we-button'],
  input: ['we-input'],
  field: ['we-form-field', 'we-input'],
  form: ['we-form-field', 'we-input'],
  search: ['Search', 'we-input'],
  text: ['we-text'],
  heading: ['we-text'],
  title: ['we-text'],
  icon: ['we-icon', 'we-icon-tile'],
  tile: ['we-icon-tile'],
  pill: ['we-badge'],
  chip: ['we-badge', 'we-tag'],
  image: ['we-image'],
  avatar: ['we-avatar', 'AvatarStack'],
  badge: ['we-badge'],
  tag: ['we-tag'],
  tab: ['we-tabs', 'we-tab'],
  tabs: ['we-tabs', 'we-tab'],
  modal: ['we-modal'],
  dialog: ['we-modal'],
  select: ['we-select'],
  dropdown: ['DropdownMenu', 'we-select'],
  switch: ['we-switch'],
  toggle: ['we-switch'],
  checkbox: ['we-checkbox'],
  grid: ['Grid'],
  card: ['Card'],
  row: ['Row'],
  column: ['Column'],
  list: ['Column'],
  graph: ['GraphView'],
  map: ['GraphView'],
  calendar: ['Calendar'],
  divider: ['we-divider'],
  tooltip: ['we-tooltip'],
  spinner: ['we-animated-icon'],
  progress: ['we-progress-bar'],
  markdown: ['we-markdown'],
  link: ['we-link'],
  date: ['we-date-picker'],
  timestamp: ['we-timestamp'],
  number: ['we-number'],
  slider: ['we-slider'],
  alert: ['we-alert'],
  skeleton: ['we-skeleton'],
  table: ['we-table', 'we-table-row', 'we-table-cell'],
  spreadsheet: ['we-table', 'we-table-row', 'we-table-cell'],
  drawer: ['we-docked-drawer', 'we-drawer'],
  inspector: ['we-docked-drawer'],
  sidebar: ['we-docked-drawer'],
};

/** Tags a template already uses — the components a change to it is most likely to touch. */
function componentsIn(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const child of node) componentsIn(child, found);
  } else if (node && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (typeof record.type === 'string' && !record.type.startsWith('$')) found.add(record.type);
    for (const value of Object.values(record)) componentsIn(value, found);
  }
  return found;
}

/**
 * Contract namespaces named anywhere in the template or the request, as written: a neutral one by a
 * member read off it (`navigation.params`), since a namespace is often an ordinary word, and one of
 * WE's own by its area (`weApp.spaces`, or `weApp.spaces.members`).
 */
function storesIn(known: ReadonlySet<string>, ...texts: string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(/\bweApp\.(\w+)\b/g))
      if (known.has(`weApp.${match[1]}`)) found.add(`weApp.${match[1]}`);
    for (const match of text.matchAll(/\b([a-z]\w*)\.\w/g)) if (known.has(match[1])) found.add(match[1]);
  }
  return found;
}

/** The most of a budget any one reference entry may take. */
const ENTRY_SHARE = 0.25;

/** The component and store entries a request implicates, as `selectReference` picks them. */
export interface SelectedReference {
  componentsIntro: string;
  storesIntro: string;
  /** The entries' text, in the order picked. */
  components: string[];
  stores: string[];
  /** Names implicated and left out to keep within the budget, components first. */
  omitted: string[];
}

/**
 * The entries a change probably needs: the components the template already uses and the request
 * names in its own words ("button" is `we-button`), and every store either mentions.
 *
 * This is what makes a small model edit well. Given the entries up front it uses them; left to ask,
 * it does not — on a 4B, 0.1 reference calls a case against Sonnet's 1.2 (`aiInfra.ts`). `budget`
 * caps the characters of the entries and of the intro to each section they come from, since on a
 * large template "every component it uses" is most of the registry; what the cap leaves out is
 * named, so it is still one lookup away.
 */
export function selectReference(
  reference: string,
  subject: { request: string; schema: unknown },
  budget = Infinity,
): SelectedReference {
  const section = sectionsByTitle(reference);
  const components = parseEntries(section('Component Registry'), COMPONENT_ENTRY, (m) => m[1]);
  const stores = parseEntries(section('Stores'), STORE_ENTRY, (m) => m[1]);

  const words = subject.request.toLowerCase().match(/[a-z]+/g) ?? [];
  const named = words.flatMap((word) => COMPONENT_WORDS[word] ?? []);
  const wanted = new Set([...componentsIn(subject.schema), ...named]);
  const schemaText = JSON.stringify(subject.schema);
  const wantedStores = storesIn(new Set(stores.entries.keys()), schemaText, subject.request);

  /*
    What fits the budget is decided with the request's own words first — they say what the change is
    about, where the template's tags only say what it might touch — and stores before components'
    long tail. The entries then come out in the order `lookup` has always written them.

    No one entry may take more than a share of the budget. A store's entry can run to nearly the
    whole of it, and taken greedily it would leave out every component the template uses; named
    instead, it is still one lookup away, and the components a change most often touches still fit.

    A section's intro is printed above its first entry, so it is paid for with that entry. The stores
    intro lists every host contract's members, and grows with each contract a host adds; left out of
    the count, it pushed the answer past its budget by however much it had grown.
  */
  const largest = budget * ENTRY_SHARE;
  const priority: [Entries, string][] = [
    ...named.map((name): [Entries, string] => [components, name]),
    ...[...wantedStores].map((name): [Entries, string] => [stores, name]),
    ...[...wanted].map((name): [Entries, string] => [components, name]),
  ];
  const kept = new Set<string>();
  const omitted: string[] = [];
  const opened = new Set<Entries>();
  let left = budget;
  for (const [from, name] of priority) {
    const key = `${from === stores ? 's' : 'c'}:${name}`;
    const entry = from.entries.get(name);
    if (!entry || kept.has(key) || omitted.includes(name)) continue;
    const cost = entry.length + (opened.has(from) ? 0 : from.intro.length);
    if (cost > left || entry.length > largest) omitted.push(name);
    else {
      kept.add(key);
      opened.add(from);
      left -= cost;
    }
  }
  const pick = (from: Entries, names: Set<string>, prefix: string) =>
    [...names].filter((name) => kept.has(`${prefix}:${name}`)).map((name) => from.entries.get(name)!);
  return {
    componentsIntro: components.intro,
    storesIntro: stores.intro,
    components: pick(components, wanted, 'c'),
    stores: pick(stores, wantedStores, 's'),
    omitted,
  };
}

export function lookupContext(
  preamble: string,
  reference: string,
  subject: { request: string; schema: SchemaNode },
): PreparedContext {
  const section = sectionsByTitle(reference);
  const components = parseEntries(section('Component Registry'), COMPONENT_ENTRY, (m) => m[1]);
  const stores = parseEntries(section('Stores'), STORE_ENTRY, (m) => m[1]);
  const selected = selectReference(reference, subject);

  const preselected = [
    '## Selected Reference',
    '',
    'Entries picked for this request from the template it edits and the words it uses. Anything else',
    'is one `we_reference` call away — look up a component, store or section before using it rather',
    'than guessing its props or members.',
    '',
    selected.componentsIntro,
    ...selected.components,
    '',
    selected.storesIntro,
    ...selected.stores,
    '',
    '### Everything that can be looked up',
    '',
    `Components: ${[...components.entries.keys()].join(', ')}`,
    `Stores: ${[...stores.entries.keys()].join(', ')}`,
    `Sections: ${Object.keys(LOOKUP_SECTIONS).join(', ')}`,
  ].join('\n');

  return {
    system: preamble + [...LOOKUP_CORE_TITLES.map(section), preselected].join('\n\n'),
    tools: [
      {
        name: 'we_reference',
        description:
          'Look up reference entries by name: components (props, slots, descriptions), stores (state and actions) and whole sections. Ask for several at once.',
        parameters: {
          type: 'object',
          properties: {
            components: { type: 'array', items: { type: 'string' }, description: 'Tags, e.g. "we-button", "Grid".' },
            stores: {
              type: 'array',
              items: { type: 'string' },
              description: 'Contract namespaces or store names, e.g. "navigation" or "spaceStore".',
            },
            sections: { type: 'array', items: { type: 'string', enum: Object.keys(LOOKUP_SECTIONS) } },
          },
        },
      },
    ],
    resolveTool: (call) => {
      if (call.name !== 'we_reference') return undefined;
      const args = call.arguments as { components?: unknown; stores?: unknown; sections?: unknown };
      const found = [
        ...describeEntries('component', components, args.components),
        ...describeEntries('store', stores, args.stores),
        ...(Array.isArray(args.sections) ? args.sections : []).map(String).map((name) => {
          const title = LOOKUP_SECTIONS[name];
          return title
            ? section(title)
            : `No section named "${name}". Sections: ${Object.keys(LOOKUP_SECTIONS).join(', ')}`;
        }),
      ];
      return found.length ? found.join('\n\n') : 'Nothing was asked for. Pass components, stores or sections.';
    },
  };
}

/** What each lookup section is for, in the words a list of topics shows. */
const LOOKUP_SUMMARIES: Record<keyof typeof LOOKUP_SECTIONS, string> = {
  recipes:
    'The shapes most pages are made of, whole and short: a list people add to, filter and count, sign up, decide',
  patterns: 'More shapes to copy: empty states, modals, forms, bylines, page shells',
  plugins: 'The named plugins GraphView and the globe accept: seeds, expanders, layouts, layers',
  panels: 'Panels a template declares in meta.panels, and where they sit',
  storePatterns: 'Reading stores, calling actions, and querying and listing records',
  modules: 'The feature modules this build ships: their stores, parts, panels and functions',
  operations: 'The declared operations a template can invoke, with their params and what they write',
  viewSlots: 'View slots: a part of a space another view can take, and how a view says what it draws',
};

/**
 * The core `lookup` puts in the prompt, split in two for documentation topics. What stays in the
 * topic an agent starts from is what every edit needs to read a template at all — its structure,
 * the rules, routing — and is about a quarter of the size. The rest, which most edits need and some
 * do not, is a few topics the start names, so a small model's window is not spent before it has
 * read the template. The editor's eval measured `lookup` with all of it in the prompt; this split
 * has not been measured.
 */
const START_TITLES = CORE_TITLES.filter((title) => title !== 'Block & Entity Models');

const EXPRESSIONS_TITLE = 'Prop-level Dynamic Logic & Expressions';

/**
 * Where the expressions section is cut into topics. Whole it is the longest thing in the reference, and
 * somebody looking up a query read every chart's options to get there. A line starting with `from`
 * begins the topic, which runs to the next one.
 */
const EXPRESSION_TOPICS: Record<string, { title: string; summary: string; from?: string }> = {
  expressions: {
    title: EXPRESSIONS_TITLE,
    summary: 'Expressions, functions and handlers — read before computing a value or handling an event',
  },
  queries: {
    title: 'Queries',
    summary: '$query and $queries: where, order, counts, linked records and trees — read before reading records',
    from: 'Query (data retrieval):',
  },
  state: {
    title: 'Local state and forms',
    summary: '$localState, what is kept across visits, and checking a form — read before holding what somebody typed',
    from: 'Local state (scoped ephemeral state):',
  },
};

const CORE_TOPICS: Record<string, { title: string; summary: string }> = {
  'design-props': {
    title: 'Design System Props',
    summary: 'Layout, colour roles, spacing and typography props — read before styling anything',
  },
  structures: {
    title: 'Block-level Dynamic Structures',
    summary: '$each, $if, $animate, $single and $routes — read before adding a list or a condition',
  },
  models: {
    title: 'Block & Entity Models',
    summary: "WE's own record types and their fields — read before querying records",
  },
};

/** A catalog's line in the function library: `  Catalog calendar, version 0.3.1 — A month as rows…`. */
const CATALOG_LINE = /^ {2}Catalog ([\w-]+), version \S+ — (.*)$/;

/** The expressions section as topics: its parts, and each host catalog's functions on their own. */
function expressionTopics(text: string, root: string): { topics: ReferenceDoc[]; catalogs: string[] } {
  const starts = Object.entries(EXPRESSION_TOPICS).map(([key, { from }]) => {
    const at = from ? text.indexOf(`\n${from}`) : 0;
    if (at < 0) throw new Error(`The expressions section has no line "${from}" — contextStrategies needs updating`);
    return { key, at };
  });
  const parts = new Map(starts.map(({ key, at }, i) => [key, text.slice(at, starts[i + 1]?.at).trim()]));

  const kept: string[] = [];
  const catalogs: { id: string; about: string; lines: string[] }[] = [];
  let inside = false;
  for (const line of parts.get('expressions')!.split('\n')) {
    const [, id, about] = line.match(CATALOG_LINE) ?? [];
    if (id) {
      inside = true;
      catalogs.push({ id, about, lines: [line.trim()] });
      kept.push(`  Catalog ${id} — ${about} Its functions, in full: \`${root}/functions/${id}\``);
    } else if (inside && line.startsWith('    ')) catalogs.at(-1)!.lines.push(line.trim());
    else {
      inside = false;
      kept.push(line);
    }
  }
  // Every function by name where the catalogs are listed, so one can be found without opening each.
  const named = kept.map((line) => {
    const catalog = catalogs.find(({ id }) => line.startsWith(`  Catalog ${id} — `));
    if (!catalog) return line;
    return `${line}\n    ${catalog.lines
      .slice(1)
      .map((fn) => fn.split('(')[0])
      .join(', ')}`;
  });
  parts.set('expressions', named.join('\n'));

  return {
    topics: [
      ...Object.entries(EXPRESSION_TOPICS).map(([key, { title, summary }]) => ({
        path: `${root}/core/${key}`,
        title,
        summary,
        text: parts.get(key)!,
      })),
      ...catalogs.map(({ id, about, lines }) => ({
        path: `${root}/functions/${id}`,
        title: `Functions: ${id}`,
        summary: about,
        text: lines.join('\n\n'),
      })),
    ],
    catalogs: catalogs.map(({ id }) => id),
  };
}

/** One documentation topic, by path. */
export interface ReferenceDoc {
  /** `template`, `template/components/we-button`… — what a host asks for it by. */
  path: string;
  title: string;
  /** One line, for a list of topics. */
  summary: string;
  text: string;
}

/**
 * The reference as documentation topics, for an agent that reads it through a host's documentation
 * tool rather than being handed a prompt — `lookup` delivered on the agent's terms.
 *
 * The root topic is `start` followed by the structural core (see `START_TITLES`), and ends with an
 * index of every other topic: the rest of the core, then one per component, store and section,
 * which is the part `lookup`'s tool answered. What `lookup` also did, and topics cannot, is
 * preselect entries from the request: an agent here has to ask.
 */
export function referenceDocs(start: string, reference: string, root = 'template'): ReferenceDoc[] {
  const section = sectionsByTitle(reference);
  const components = parseEntries(section('Component Registry'), COMPONENT_ENTRY, (m) => m[1]);
  const stores = parseEntries(section('Stores'), STORE_ENTRY, (m) => m[1]);

  /** `- we-draggable (LayoutElement) — Makes whatever…` → `Makes whatever…`, or the kind when there is no description. */
  const describe = (name: string, entry: string): string => {
    const head = entry.split('\n')[0].replace(/^- /, '').slice(name.length).trim();
    const said = head.split(' — ')[1]?.trim();
    return said || (head ? `${name} ${head}` : name);
  };

  const expressions = expressionTopics(section(EXPRESSIONS_TITLE), root);
  const topics: ReferenceDoc[] = [
    ...expressions.topics,
    ...Object.entries(CORE_TOPICS).map(([key, { title, summary }]) => ({
      path: `${root}/core/${key}`,
      title,
      summary,
      text: section(title),
    })),
    ...[...components.entries].map(([name, entry]) => ({
      path: `${root}/components/${name}`,
      title: name,
      summary: describe(name, entry),
      text: [components.intro, entry].join('\n\n'),
    })),
    ...[...stores.entries].map(([name, entry]) => ({
      path: `${root}/stores/${name}`,
      title: name,
      summary: `The state and actions of ${name}`,
      text: [stores.intro, entry].join('\n\n'),
    })),
    ...Object.entries(LOOKUP_SECTIONS).map(([key, title]) => ({
      path: `${root}/sections/${key}`,
      title,
      summary: LOOKUP_SUMMARIES[key],
      text: section(title),
    })),
  ];

  const index = [
    '## Everything else, by documentation topic',
    '',
    'Each of these is a documentation topic of its own. Read the ones a change needs before writing',
    'patches — guessing a component, prop or store is the most common reason a patch is refused.',
    '',
    `The rest of the core, as \`${root}/core/<name>\` — most edits need the first three:`,
    ...Object.entries({ ...EXPRESSION_TOPICS, ...CORE_TOPICS }).map(([key, { summary }]) => `- ${key} — ${summary}`),
    '',
    `Functions a host lends expressions, as \`${root}/functions/<catalog>\`: ${expressions.catalogs.join(', ')}`,
    '',
    `Components, as \`${root}/components/<name>\`: ${[...components.entries.keys()].join(', ')}`,
    '',
    `Stores, as \`${root}/stores/<name>\`: ${[...stores.entries.keys()].join(', ')}`,
    '',
    `Sections, as \`${root}/sections/<name>\`:`,
    ...Object.keys(LOOKUP_SECTIONS).map((key) => `- ${key} — ${LOOKUP_SUMMARIES[key]}`),
  ].join('\n');

  return [
    {
      path: root,
      title: 'Editing a WE template',
      summary: 'Start here: the template tools, how a patch is written, and how a template is built',
      text: start + [...START_TITLES.map(section), index].join('\n\n'),
    },
    ...topics,
  ];
}

export function prepareContext(
  strategy: ContextStrategyId,
  preamble: string,
  reference: string,
  subject: { request: string; schema: SchemaNode },
): PreparedContext {
  switch (strategy) {
    case 'sections':
      return sectionsContext(preamble, reference);
    case 'lookup':
      return lookupContext(preamble, reference, subject);
    default:
      return fullContext(preamble, reference);
  }
}
