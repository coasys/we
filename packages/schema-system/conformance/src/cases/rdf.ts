/**
 * RDF-reading vector inputs: a template, read through the spec's JSON-LD context. The recorded
 * output is the triples it denotes, as canonical N-Quads; reading them back gives the template.
 *
 * Case ids are append-only.
 */
export interface RdfCase {
  id: string;
  note: string;
  template: Record<string, unknown>;
  /** Why the case no longer holds. It keeps its id, so nothing reuses it, and is recorded with nothing to judge. */
  retired?: string;
}

const meta = { name: 'Case', description: 'An RDF case', icon: 'graph' };

export const RDF_CASES: RdfCase[] = [
  {
    id: 'rdf.minimal',
    note: 'a node is a blank node typed by its `type` in the we: vocabulary; text children are an rdf:List of literals',
    template: { schemaVersion: 1, meta, type: 'Column', children: ['Hello', 'world'] },
  },
  {
    id: 'rdf.values-are-json',
    note: 'local state and queries are rdf:JSON literals; a prop is a triple of its own: text a literal, an expression a node, a list an rdf:List whose null is a JSON literal',
    template: {
      schemaVersion: 1,
      meta,
      type: 'Column',
      $localState: { open: { type: 'boolean', initial: false } },
      $queries: { posts: { entity: 'Post', limit: 5 } },
      props: { gap: '300', label: { $: 'local.open ? "Close" : "Open"' }, items: [1, null, 'a'] },
      children: [],
    },
  },
  {
    id: 'rdf.expression-child',
    note: 'an expression in children is a node holding its source as a literal of we:expression',
    template: { schemaVersion: 1, meta, type: 'we-text', children: ['n = ', { $: 'count(local.rows)' }] },
  },
  {
    id: 'rdf.every-position',
    note: 'children, routes, slots, $defs and a $ref each become triples; a slot or a shape keeps its name as we:slotName or we:defName',
    template: {
      schemaVersion: 1,
      meta: { ...meta, panels: [{ id: 'side', node: { type: 'we-text', children: ['panel'] } }] },
      type: 'Column',
      id: 'root',
      $defs: { d1: { type: 'Card', children: ['shared'] } },
      children: [
        { type: '$ref', props: { def: 'd1' } },
        { type: 'Card', key: 'k1', slots: { header: { type: 'Row', children: ['head'] } } },
        { type: 'we-tab', slot: 'nav', children: ['A'] },
        { type: 'FlipCard', props: { front: { type: 'Card', children: ['front'] } } },
        { type: '$routes' },
      ],
      routes: [
        { path: '/', type: 'Column', keepAlive: true, children: ['home'] },
        { path: '/old', redirect: '/' },
        { path: '/board', type: 'Column', children: [{ type: '$routes' }], routes: [{ path: '/', type: 'Row' }] },
      ],
    },
  },
  {
    id: 'rdf.styles-theme-fork',
    note: 'styles and theme are JSON literals; the editing bookkeeping is literals of its own',
    template: {
      schemaVersion: 1,
      meta,
      type: 'Column',
      forkedFrom: 'd1',
      styles: { filter: 'blur(2px)' },
      theme: { themeName: 'dark' },
      children: [],
    },
  },
  {
    id: 'rdf.props-as-triples',
    note: 'each prop is one triple under we:prop/<name>, a name like a key of the format included; a number and a boolean are typed literals, data and an empty props one JSON literal each, a token a node, and a node in a node prop a node',
    template: {},
    retired:
      'its template held a handler the format does not have, so it was no valid document: rdf.props-as-triples-valid pins the same',
  },
  {
    id: 'rdf.leave-guard',
    note: 'a leaveGuard is one rdf:JSON literal holding the guard as written, its expression included',
    template: {
      schemaVersion: 1,
      meta,
      type: 'Column',
      $localState: { draft: { type: 'string', initial: '' } },
      leaveGuard: { when: { $: "local.draft != ''" }, message: 'Your note is not saved.' },
    },
  },
  {
    id: 'rdf.props-as-triples-valid',
    note: 'each prop is one triple under we:prop/<name>, a name like a key of the format included; a number and a boolean are typed literals, data and an empty props one JSON literal each, a token a node, and a node in a node prop a node',
    template: {
      schemaVersion: 1,
      meta,
      type: 'Column',
      props: { gap: 300, wrap: false, type: 'email', id: 'field', options: { a: [1, 2] } },
      children: [
        { type: 'we-divider', props: {} },
        {
          type: '$each',
          props: { items: { $query: { entity: 'Post', limit: 3 } }, as: 'post' },
          children: [{ type: 'we-text', children: [{ $: 'post.title' }] }],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.open' },
            then: { type: 'we-text', props: { variant: 'caption' }, children: ['open'] },
          },
        },
        { type: 'we-button', props: { label: 'Go', onClick: { $invoke: 'navigation.navigate', args: ['~/board'] } } },
      ],
    },
  },
];
