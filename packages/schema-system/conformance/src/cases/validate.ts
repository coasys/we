/**
 * Validator vector inputs: a document, and what a validator reports about it.
 *
 * Each case is judged as a whole document: a template (with `meta`) or, where `fragment` is set, a
 * node on its own. The recorder runs WE's validator against WE's catalog; a case names only the core
 * catalog's vocabulary, so what it pins is the format's rule rather than a catalog's contents.
 *
 * What is compared is the set of error paths. Messages say why, for the reader, and are informative.
 *
 * Case ids are append-only: a case is never renamed or reused.
 */
import type { SchemaNode } from '@we/schema-shared';

export interface ValidateCase {
  id: string;
  note: string;
  document: unknown;
  /**
   * Record the warnings too, for a case whose point is what a validator advises. Most cases leave
   * it out: what a validator advises is its own, and only a warning the format asks for is pinned.
   */
  warnings?: true;
  /**
   * Modules the catalog is judged with, besides its own, each with the names of the functions it
   * lends — for a case about a module's functions, so it names none of a real deployment's modules.
   */
  modules?: { id: string; functions: string[] }[];
  /** Judge `document` as one of the deployment's own space or view templates. */
  builtIn?: true;
  /**
   * Judge `document` as a template this bundle carries: the bundle declares these record types,
   * workflows and operations (an operation by its bare name, which the bundle's templates call as
   * `<id>.<name>`). Their IRIs are the bundle's: `we://bundle/<id>/<Name>` for a record type, and
   * `we://bundle/<id>/workflows/<name>` and `…/operations/<name>`. The recorder also records `filled`:
   * the `meta.requires` lists a tool derives from the body, the bundle's names and the core catalog's.
   */
  bundle?: { id: string; recordTypes?: string[]; workflows?: string[]; operations?: string[] };
  /**
   * Why the rule the case pinned no longer holds. A retired case keeps its id, so nothing reuses it,
   * and is recorded with nothing to compare.
   */
  retired?: string;
}

const meta = { name: 'Case', description: 'A validator case', icon: 'check' };

/** A template around `children`, valid apart from what the case puts in it. */
const template = (children: unknown[], extra: Record<string, unknown> = {}): unknown => ({
  schemaVersion: 1,
  meta,
  type: 'Column',
  children,
  ...extra,
});

/** A template reading one query, `q`, declared on its root. */
const querying = (document: unknown, entity: unknown): unknown => ({
  ...(document as object),
  $queries: { q: { entity } },
});

/** A template declaring `requires`, around `children`. */
const requiring = (requires: Record<string, string[] | Record<string, string>>, children: unknown[]): unknown => ({
  ...(template(children) as object),
  meta: { ...meta, requires },
});

/** A format-2 template: `meta.requires` as versioned maps. */
const versioned = (requires: Record<string, unknown>, children: unknown[], role?: 'app'): unknown => ({
  ...(template(children) as object),
  schemaVersion: 2,
  meta: { ...meta, ...(role ? { role } : {}), requires },
});

const text = (...children: unknown[]): SchemaNode => ({ type: 'we-text', children }) as SchemaNode;

const C = (
  id: string,
  note: string,
  document: unknown,
  opts: Pick<ValidateCase, 'warnings' | 'modules' | 'builtIn' | 'bundle' | 'retired'> = {},
): ValidateCase => ({
  id,
  note,
  document,
  ...opts,
});

export const VALIDATE_CASES: ValidateCase[] = [
  /* ── valid ──────────────────────────────────────────────────────────────────────────────── */
  C('validate.valid.minimal', 'a template with a version, meta and one node is valid', template([text('Hello')])),
  C(
    'validate.valid.local-and-ref',
    'local state read in its subtree and a $ref naming a shape are valid',
    template([{ type: '$ref', props: { def: 'd1' } }, text({ $: 'local.title' })], {
      $localState: { title: { type: 'string', initial: '' } },
      $defs: { d1: { type: 'Card', children: [text('Shared')] } },
    }),
  ),

  /* ── format versions ────────────────────────────────────────────────────────────────────── */
  C('validate.version.newer', 'a format newer than the validator reads is refused before anything else', {
    ...(template([{ type: 'NoSuchThing' }]) as object),
    schemaVersion: 99,
  }),
  C('validate.version.not-a-number', 'a version that is not a whole number is refused', {
    ...(template([text('x')]) as object),
    schemaVersion: 'one',
  }),
  C('validate.version.zero', 'a version below 1 is refused', {
    ...(template([text('x')]) as object),
    schemaVersion: 0,
  }),

  /* ── structure ──────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.structure.unknown-key',
    'a node carrying a key outside the closed set is invalid',
    template([{ type: 'Row', colour: 'red' }]),
  ),
  C(
    'validate.structure.child-number',
    'a child that is neither text nor an object is invalid',
    template([text('a'), 42]),
  ),
  C(
    'validate.structure.query-in-children',
    'a query in children is invalid: only an expression may stand there',
    template([{ $query: { entity: 'Post' } }]),
  ),
  C(
    'validate.structure.handler-in-children',
    'a handler in children is invalid',
    template([{ $invoke: 'navigation.navigate', args: ['~/'] }]),
  ),
  C(
    'validate.structure.defs-not-root',
    '$defs on any node but the root is invalid',
    template([{ type: 'Row', $defs: { d1: text('x') } }]),
  ),
  C(
    'validate.structure.unknown-token',
    'an object with a $ key that is no token of the format is invalid',
    template([{ type: 'we-text', props: { text: { $nope: 'x' } } }]),
  ),

  /* ── queries ────────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.query.unknown-key',
    'a key the query language does not have is an error',
    template([
      { type: '$each', props: { items: { $query: { entity: 'TaskBlock', wheer: {} } } }, children: [text('a')] },
    ]),
  ),
  C(
    'validate.query.unknown-operator',
    'an operator the query language does not have is an error',
    template([
      {
        type: '$each',
        props: { items: { $query: { entity: 'TaskBlock', where: { state: { in: ['open'] } } } } },
        children: [text('a')],
      },
    ]),
  ),

  /* ── node rules ─────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.if.children',
    '$if draws then or else and never children, so children on it are an error',
    template([{ type: '$if', props: { condition: true, then: text('then') }, children: [text('never')] }]),
  ),
  C(
    'validate.if.token-branch',
    'a token where $if takes a node is an error',
    template([{ type: '$if', props: { condition: true, then: { $: "'text'" } } }]),
  ),
  C(
    'validate.slot.in-template',
    "a template may not write a $slot outlet: chrome is the modules'",
    template([{ type: '$slot', props: { anchor: 'call-controls' } }]),
  ),
  C('validate.component.unknown', 'a component the catalog does not have is an error', template([{ type: 'Collumn' }])),
  C(
    'validate.element.refused',
    'a native element off the allowlist is an error',
    template([{ type: 'script', children: ['alert(1)'] }]),
  ),

  /* ── values ─────────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.value.unknown-radius',
    'a radius that is not on the scale is an error',
    template([{ type: 'Card', props: { r: '42' } }]),
  ),
  C(
    'validate.value.unknown-space',
    'a spacing value that is not on the scale is an error',
    template([{ type: 'Column', props: { gap: '450' } }]),
  ),
  C(
    'validate.value.string-reference',
    'a string spelling a reference is refused: a reference is an expression',
    template([{ type: 'we-text', props: { text: '$item.name' } }]),
  ),
  C(
    'validate.expression.syntax',
    'an expression that does not parse is an error at the token',
    template([text({ $: 'a +' })]),
  ),
  C(
    'validate.expression.undeclared-local',
    'reading a local nothing declares is an error',
    template([text({ $: 'local.missing' })]),
  ),

  /* ── handlers ───────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.reset-local.undeclared',
    '$resetLocal of a field no scope declares is an error; $scope and a declared field are not',
    template(
      [
        { type: 'we-button', props: { onClick: { $resetLocal: 'title' } }, children: ['Reset title'] },
        { type: 'we-button', props: { onClick: { $resetLocal: '$scope' } }, children: ['Reset all'] },
        { type: 'we-button', props: { onClick: { $resetLocal: 'nope' } }, children: ['Reset nothing'] },
      ],
      { $localState: { title: { type: 'string', initial: '' } } },
    ),
  ),
  C(
    'validate.set-local.undeclared',
    '$setLocal of a field no scope declares is an error',
    template([{ type: 'we-button', props: { onClick: { $setLocal: 'nope', value: 1 } }, children: ['Set'] }]),
  ),

  /* ── shared shapes ──────────────────────────────────────────────────────────────────────── */
  C(
    'validate.ref.missing',
    'a $ref naming no shape is an error, at the $ref',
    template([{ type: '$ref', props: { def: 'nope' } }], { $defs: { d1: text('x') } }),
  ),
  C(
    'validate.ref.no-defs',
    'a $ref in a document with no $defs is an error',
    template([{ type: '$ref', props: { def: 'd1' } }]),
  ),
  C(
    'validate.ref.cycle',
    'a shape that reaches itself is an error, where the cycle closes',
    template([{ type: '$ref', props: { def: 'd1' } }], {
      $defs: {
        d1: { type: 'Row', children: [{ type: '$ref', props: { def: 'd2' } }] },
        d2: { type: 'Row', children: [{ type: '$ref', props: { def: 'd1' } }] },
      },
    }),
  ),
  C(
    'validate.ref.inside-shape-reported-per-use',
    'a mistake inside a shape is reported at each place the shape is used',
    template(
      [
        { type: '$ref', props: { def: 'd1' } },
        { type: 'Row', children: [{ type: '$ref', props: { def: 'd1' } }] },
      ],
      {
        $defs: { d1: { type: 'Collumn' } },
      },
    ),
  ),

  /* ── scope ──────────────────────────────────────────────────────────────────────────────── */
  C(
    'validate.scope.route-reads-root',
    "a route reads the root's local state: lexical scope",
    template([{ type: '$routes' }], {
      $localState: { count: { type: 'number', initial: 0 } },
      routes: [{ path: '/', type: 'Column', children: [text({ $: 'local.count' })] }],
    }),
  ),
  C(
    'validate.scope.route-not-outlet',
    'a route does not read what is declared between the root and its outlet',
    template(
      [{ type: 'Column', $localState: { near: { type: 'string', initial: '' } }, children: [{ type: '$routes' }] }],
      {
        routes: [{ path: '/', type: 'Column', children: [text({ $: 'local.near' })] }],
      },
    ),
  ),
  C(
    'validate.scope.route-not-outlet-advice',
    'a route reading what is declared on the way to its outlet is told to move it to the node with routes; a route reading what is declared beside the outlet is not',
    template(
      [
        { type: 'Row', $localState: { beside: { type: 'string', initial: '' } }, children: [] },
        { type: 'Column', $localState: { near: { type: 'string', initial: '' } }, children: [{ type: '$routes' }] },
      ],
      {
        routes: [
          { path: '/', type: 'Column', children: [text({ $: 'local.near' })] },
          { path: '/beside', type: 'Column', children: [text({ $: 'local.beside' })] },
        ],
      },
    ),
    { warnings: true },
  ),
  C(
    'validate.scope.panel-not-tree-advice',
    "a panel reading what is declared below the root is told to move it to the template's root",
    {
      ...(template([
        { type: 'Column', $localState: { inner: { type: 'string', initial: '' } }, children: [] },
      ]) as object),
      meta: { ...meta, panels: [{ id: 'side', node: text({ $: 'local.inner' }) }] },
    },
    { warnings: true },
  ),
  C('validate.scope.panel-reads-root', "a panel's node reads the root's local state", {
    ...(template([text('x')], { $localState: { count: { type: 'number', initial: 0 } } }) as object),
    meta: { ...meta, panels: [{ id: 'side', node: text({ $: 'local.count' }) }] },
  }),
  C(
    'validate.node-prop.judged',
    "a component's declared node prop is judged as a node",
    template([{ type: 'FlipCard', props: { front: { type: 'Collumn' } } }]),
  ),
  C(
    'validate.node-prop.undeclared-is-data',
    'a node-shaped value in a prop the component does not declare is data, not judged',
    template([{ type: 'Card', props: { front: { type: 'Collumn' } } }]),
  ),

  /* ── meta.requires ──────────────────────────────────────────────────────────────────────── */
  C(
    'validate.requires.absent',
    'with no meta.requires nothing is checked against it: a template for its own host may name modules freely',
    template([text({ $: 'modules.call.active' }), text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.module-unlisted',
    'once meta.requires is written, a module the template names and does not list is an error',
    requiring({ modules: [] }, [text({ $: 'modules.call.active' })]),
  ),
  C(
    'validate.requires.module-part-unlisted',
    "a module's part counts as naming the module",
    requiring({ modules: [] }, [{ type: '$part', props: { id: 'call.tile' } }]),
  ),
  C(
    'validate.requires.module-listed',
    'a module the template names and lists is valid',
    requiring({ modules: ['call'] }, [text({ $: 'modules.call.active' })]),
  ),
  C(
    'validate.requires.optional-module-listed',
    'a module the template names and lists in optionalModules is valid: it does without the module where absent',
    requiring({ modules: [], optionalModules: ['flux'] }, [text({ $: 'modules.flux.active' })]),
  ),
  C(
    'validate.requires.contract-unlisted',
    'with contracts written, a contract namespace the template names and does not list is an error',
    requiring({ contracts: [] }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.contract-listed',
    'a contract the template names and lists, by id, is valid',
    requiring({ contracts: ['navigation', 'view-state'] }, [
      text({ $: 'navigation.params.tab' }),
      { type: 'we-button', props: { onClick: { $invoke: 'viewState.closePanel', args: ['side'] } }, children: ['x'] },
    ]),
  ),
  C(
    'validate.requires.contract-unknown',
    'a listed contract that is not a host contract is an error',
    requiring({ contracts: ['navigation', 'nowhere'] }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.modules-only-not-portable',
    'modules alone do not declare a template portable: contracts it names need not be listed',
    requiring({ modules: [] }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.host-only-warned',
    'a template that writes contracts declares itself portable, so a member only its first host has is warned about',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' })]),
    {
      retired: 'such a member is an error in a portable template, not a warning: validate.portable.host-only-error',
    },
  ),
  C(
    'validate.portable.host-only-error',
    'a template that writes contracts declares itself portable, so a member only its first host has is an error',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' })]),
    {
      retired:
        'the member it named, spaceStore.myMentions, is no longer one WE has: validate.portable.host-only-error-store-member',
    },
  ),
  C(
    'validate.portable.ratchet-allows',
    'a deployment holding its own portable template to a recorded baseline allows the uses the baseline holds',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' })]),
    {
      retired:
        'the member it named, spaceStore.myMentions, is no longer one WE has: validate.portable.ratchet-allows-store-member',
    },
  ),
  C(
    'validate.portable.ratchet-above-fails',
    'a use past the baseline is an error',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' }), text({ $: 'spaceStore.myMentions' })]),
    {
      retired:
        'the member it named, spaceStore.myMentions, is no longer one WE has: validate.portable.ratchet-above-fails-store-member',
    },
  ),
  C(
    'validate.portable.ratchet-below-fails',
    'a count below the baseline is an error too, until the baseline is lowered: a use converted away cannot come back',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' })]),
    {
      retired:
        'the member it named, spaceStore.myMentions, is no longer one WE has: validate.portable.ratchet-below-fails-store-member',
    },
  ),
  C(
    'validate.portable.ratchet-new-member-fails',
    'a member the baseline does not hold is an error, however few its uses',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.myMentions.length' }), text({ $: 'sessionStore.bootState' })]),
    {
      retired:
        'the member it named, spaceStore.myMentions, is no longer one WE has: validate.portable.ratchet-new-member-fails-store-member',
    },
  ),
  C(
    'validate.portable.host-only-error-store-member',
    'a template that writes contracts declares itself portable, so a member only its first host has is an error',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.spaceGate.length' })]),
    {
      retired:
        'there is no WE-host-only use any more: what only WE has is a member of one of its app contracts, which a template lists like any contract (validate.weapp.*)',
    },
  ),
  C(
    'validate.portable.ratchet-allows-store-member',
    'a deployment holding its own portable template to a recorded baseline allows the uses the baseline holds',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.spaceGate.length' })]),
    {
      retired:
        'there is no WE-host-only use any more: what only WE has is a member of one of its app contracts, which a template lists like any contract (validate.weapp.*)',
    },
  ),
  C(
    'validate.portable.ratchet-above-fails-store-member',
    'a use past the baseline is an error',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.spaceGate.length' }), text({ $: 'spaceStore.spaceGate' })]),
    {
      retired:
        'there is no WE-host-only use any more: what only WE has is a member of one of its app contracts, which a template lists like any contract (validate.weapp.*)',
    },
  ),
  C(
    'validate.portable.ratchet-below-fails-store-member',
    'a count below the baseline is an error too, until the baseline is lowered: a use converted away cannot come back',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.spaceGate.length' })]),
    {
      retired:
        'there is no WE-host-only use any more: what only WE has is a member of one of its app contracts, which a template lists like any contract (validate.weapp.*)',
    },
  ),
  C(
    'validate.portable.ratchet-new-member-fails-store-member',
    'a member the baseline does not hold is an error, however few its uses',
    requiring({ contracts: [] }, [text({ $: 'spaceStore.spaceGate.length' }), text({ $: 'sessionStore.bootState' })]),
    {
      retired:
        'there is no WE-host-only use any more: what only WE has is a member of one of its app contracts, which a template lists like any contract (validate.weapp.*)',
    },
  ),
  /* ── WE's own app contracts ─────────────────────────────────────────────────────────────── */
  C(
    'validate.weapp.unlisted',
    "a member of WE's own app contract is a contract member like any other: named and not listed is an error",
    versioned({ contracts: {} }, [text({ $: 'weApp.spaces.spaceGate.length' })]),
  ),
  C(
    'validate.weapp.listed',
    'a WE app contract listed by its id and a range is valid, and says the template needs WE',
    versioned({ contracts: { 'we://app/spaces': '^0.1' } }, [text({ $: 'weApp.spaces.spaceGate.length' })]),
  ),
  C(
    'validate.weapp.out-of-range',
    'a WE app contract listed at a range its host does not provide is an error',
    versioned({ contracts: { 'we://app/spaces': '^0.2' } }, [text({ $: 'weApp.spaces.spaceGate.length' })]),
  ),
  C(
    'validate.weapp.unknown-area',
    'a weApp area WE does not have is an error',
    versioned({ contracts: {} }, [text({ $: 'weApp.nowhere.thing' })]),
  ),
  C(
    'validate.weapp.unknown-member',
    "a member WE's app contract does not hold is an error",
    versioned({ contracts: { 'we://app/spaces': '^0.1' } }, [text({ $: 'weApp.spaces.notAMember' })]),
  ),
  C(
    'validate.weapp.store-name',
    "a member written under the store that holds it in WE is an error, naming the app contract's name",
    versioned({ contracts: { 'we://app/spaces': '^0.1' } }, [text({ $: 'spaceStore.spaceGate.length' })]),
  ),
  C(
    'validate.weapp.invoke',
    "an action of WE's app contract is called by its three-part name",
    versioned({ contracts: { 'we://app/chrome': '^0.1' } }, [
      {
        type: 'we-button',
        props: { onClick: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [true] } },
        children: ['x'],
      },
    ]),
  ),
  C(
    'validate.portable.module-member-undeclared',
    "a module member the module does not declare public is an error: a module's store cannot hide a host member",
    requiring({ contracts: [], modules: ['call'] }, [text({ $: 'modules.call.notAMember' })]),
  ),
  C(
    'validate.portable.unknown-module',
    'a module in modules that the deployment does not ship is an error',
    requiring({ contracts: [], modules: ['nowhere'] }, [text('x')]),
  ),
  C(
    'validate.portable.unknown-optional-module-ok',
    'a module in optionalModules that the deployment does not ship is never reported: what reads it draws nothing',
    requiring({ contracts: [], optionalModules: ['nowhere'] }, [
      {
        type: '$if',
        props: { condition: { $: 'modules.nowhere' }, then: text({ $: 'modules.nowhere.count' }) },
      },
    ]),
  ),
  C(
    'validate.builtin.must-declare',
    "one of the deployment's own space or view templates must write meta.requires.contracts",
    template([text('x')]),
    { builtIn: true },
  ),
  C(
    'validate.requires.optional-contract-listed',
    'a contract the template lists in optionalContracts, gating what it draws from it on the namespace read whole, is valid',
    requiring({ contracts: ['navigation'], optionalContracts: ['shell'] }, [
      text({ $: 'navigation.params.tab' }),
      {
        type: '$if',
        props: {
          condition: { $: 'shell' },
          then: { type: 'we-button', props: { onClick: { $invoke: 'shell.openCreateSpace' } }, children: ['x'] },
        },
      },
    ]),
  ),
  C(
    'validate.requires.optional-contract-unknown',
    'an id in optionalContracts that is not a host contract is an error, wherever it is written',
    requiring({ optionalContracts: ['nowhere'] }, [text('x')]),
  ),
  C(
    'validate.requires.store-read-whole',
    'a store read whole is still an error: only a contract namespace reads as a value',
    template([text({ $: 'spaceStore' })]),
  ),
  C(
    'validate.requires.unknown-key',
    'meta.requires holds only the keys the format defines; another key is an error, not something a host may skip',
    requiring({ contracts: [], engines: ['forest'] }, [text('x')]),
  ),
  /* ── meta.requires.functions ────────────────────────────────────────────────────────────── */
  C(
    'validate.requires.functions.unlisted',
    'with functions written, a function catalog the template calls and does not list is an error',
    requiring({ functions: [] }, [text({ $: 'monthLabel({ offset: 1 })' })]),
  ),
  C(
    'validate.requires.functions.listed',
    'a catalog the template calls and lists, by id, is valid; a core function names no catalog',
    requiring({ functions: ['calendar'] }, [text({ $: "join([monthLabel({ offset: 1 }), yearLabel()], ' ')" })]),
  ),
  C(
    'validate.requires.functions.unknown',
    'a listed catalog id that is not a function catalog is an error',
    requiring({ functions: ['calendar', 'weather'] }, [text({ $: 'monthLabel()' })]),
  ),
  C(
    'validate.requires.functions.method-call',
    'x.f(y) is f(x, y): a catalog function called as a method names its catalog too, here where contracts alone is written',
    requiring({ contracts: [] }, [text({ $: "'2026-02-01'.monthLabel()" })]),
  ),
  C(
    'validate.requires.functions.module',
    "a module's function names its module, which requires.modules must list; it names no catalog",
    requiring({ functions: [], modules: [] }, [text({ $: "count(votesTally({ options: 'a, b' }))" })]),
    { modules: [{ id: 'votes', functions: ['votesTally'] }] },
  ),
  /* ── meta.requires: versioned entries (format 2) ───────────────────────────────────────── */
  C(
    'validate.requires.versioned.in-range',
    'format 2 names each contract with the range it was written against; one this host satisfies is valid',
    versioned({ contracts: { navigation: '^0.5' } }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.versioned.out-of-range',
    'a range the host’s version does not satisfy is an error: the host would refuse the template',
    versioned({ contracts: { navigation: '^9.0' } }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.versioned.not-a-range',
    'a version that is not "*", a version, or one prefixed with ^, ~ or >= is an error',
    versioned({ contracts: { navigation: 'latest' } }, [text({ $: 'navigation.params.tab' })]),
  ),
  C(
    'validate.requires.versioned.depth-on-contract',
    'a contract may say the depths it is met at',
    versioned({ contracts: { navigation: { version: '^0.5', depth: ['whole', 'steps'] } } }, [
      text({ $: 'navigation.params.tab' }),
    ]),
  ),
  C(
    'validate.requires.versioned.depth-elsewhere',
    'only a contract is met at a depth: a depth on a function catalog is an error',
    versioned({ contracts: {}, functions: { calendar: { version: '^0.2', depth: ['whole'] } } }, [
      text({ $: 'monthLabel()' }),
    ]),
  ),
  C(
    'validate.requires.parts.unlisted',
    'with requires written, a host part an app template places and does not list is an error',
    versioned({ contracts: {} }, [{ type: '$part', props: { id: 'host.sidebar' } }], 'app'),
  ),
  C(
    'validate.requires.parts.listed',
    'a host part listed in parts, at a range the host satisfies, is valid',
    versioned(
      { contracts: {}, parts: { 'host.sidebar': '^1.0' } },
      [{ type: '$part', props: { id: 'host.sidebar' } }],
      'app',
    ),
  ),
  C(
    'validate.requires.parts.unknown',
    'a listed part that is not a host part is an error',
    versioned({ contracts: {}, optionalParts: { 'host.nowhere': '*' } }, [text('x')]),
  ),
  /* ── meta.requires: names by IRI ───────────────────────────────────────────────────────── */
  C(
    'validate.requires.recordTypes.listed',
    'a record type the space provides is named once its IRI is listed in requires.recordTypes',
    querying(
      requiring({ contracts: [], recordTypes: { Sighting: 'https://birds.example/#Sighting' } }, [text('x')]),
      'Sighting',
    ),
  ),
  C(
    'validate.requires.recordTypes.unlisted',
    'a record type that is neither built in nor listed resolves to nothing: an error',
    querying(requiring({ contracts: [] }, [text('x')]), 'Sighting'),
  ),
  C(
    'validate.requires.recordTypes.name-not-iri-tail',
    "a model entry whose name is not its IRI's last segment names a type no space holds under that name",
    querying(
      requiring({ contracts: [], recordTypes: { Sighting: 'https://birds.example/#Observation' } }, [text('x')]),
      'Sighting',
    ),
  ),
  C(
    'validate.requires.recordTypes.not-an-iri',
    'an alias list entry that is not an absolute IRI is an error',
    requiring({ contracts: [], workflows: { tasks: 'tasks' } }, [text('x')]),
  ),
  C(
    'validate.requires.recordTypes.computed',
    'a type chosen at run time is generic over the space and needs no entry',
    querying(requiring({ contracts: [] }, [text('x')]), { $: "'Post'" }),
  ),
  /* ── meta.requires: every name the body uses is listed, whoever provides it ───────────────── */
  C(
    'validate.requires.recordTypes.builtin-unlisted',
    'a built-in record type the template uses is listed like any other: unlisted, it is an error',
    querying(requiring({ contracts: [], catalogs: ['core'] }, [text('x')]), 'TaskBlock'),
  ),
  C(
    'validate.requires.recordTypes.builtin-listed',
    'a built-in record type listed at its own IRI is valid',
    querying(
      requiring({ contracts: [], catalogs: ['core'], recordTypes: { TaskBlock: 'we://TaskBlock' } }, [text('x')]),
      'TaskBlock',
    ),
  ),
  C(
    'validate.requires.recordTypes.bundle-own-unlisted',
    "a record type the template's own bundle declares is listed too: the bundle satisfies the entry, it does not excuse it",
    querying(requiring({ contracts: [], catalogs: ['core'] }, [text('x')]), 'Sighting'),
    { bundle: { id: 'birds', recordTypes: ['Sighting'] } },
  ),
  C(
    'validate.requires.recordTypes.bundle-own-listed',
    "the bundle's own record type listed at the bundle's IRI is valid",
    querying(
      requiring({ contracts: [], catalogs: ['core'], recordTypes: { Sighting: 'we://bundle/birds/Sighting' } }, [
        text('x'),
      ]),
      'Sighting',
    ),
    { bundle: { id: 'birds', recordTypes: ['Sighting'] } },
  ),
  C(
    'validate.requires.recordTypes.bundle-own-other-iri',
    "the bundle's own record type listed under another IRI would make the name mean two things: an error",
    querying(
      requiring({ contracts: [], catalogs: ['core'], recordTypes: { Sighting: 'https://birds.example/#Sighting' } }, [
        text('x'),
      ]),
      'Sighting',
    ),
    { bundle: { id: 'birds', recordTypes: ['Sighting'] } },
  ),
  C(
    'validate.requires.operations.unlisted',
    "an operation the template calls is listed, the bundle's own and the core catalog's alike",
    requiring({ contracts: [], catalogs: ['core'] }, [
      { type: 'we-button', props: { onClick: { $invoke: 'ops.birds.logSighting' } }, children: ['Log'] },
      { type: 'we-button', props: { onClick: { $invoke: 'ops.core.createRecord' } }, children: ['New'] },
    ]),
    { bundle: { id: 'birds', operations: ['logSighting'] } },
  ),
  C(
    'validate.requires.operations.listed',
    "operations listed at their declarers' IRIs are valid",
    requiring(
      {
        contracts: [],
        catalogs: ['core'],
        operations: {
          'birds.logSighting': 'we://bundle/birds/operations/logSighting',
          'core.createRecord': 'we://operations/createRecord',
        },
      },
      [
        { type: 'we-button', props: { onClick: { $invoke: 'ops.birds.logSighting' } }, children: ['Log'] },
        { type: 'we-button', props: { onClick: { $invoke: 'ops.core.createRecord' } }, children: ['New'] },
      ],
    ),
    { bundle: { id: 'birds', operations: ['logSighting'] } },
  ),
  C(
    'validate.requires.workflows.unlisted',
    "a workflow the template names is listed, the bundle's own included",
    requiring({ contracts: ['workflows'], catalogs: ['core'] }, [
      {
        type: 'we-button',
        props: { onClick: { $invoke: 'workflows.start', args: ['review', 'r1'] } },
        children: ['Start'],
      },
    ]),
    { bundle: { id: 'birds', workflows: ['review'] } },
  ),
  C(
    'validate.requires.absent-names-unchecked',
    'a template that writes no requires is written for one host, and is not held to listing what it names',
    querying(template([text('x')]), 'TaskBlock'),
  ),
  C(
    'validate.module-function.clash',
    'a function two modules both lend is an error where it is called: which one answers is not known',
    template([text({ $: 'count(sharedName())' })]),
    {
      modules: [
        { id: 'one', functions: ['sharedName'] },
        { id: 'two', functions: ['sharedName'] },
      ],
    },
  ),
];
