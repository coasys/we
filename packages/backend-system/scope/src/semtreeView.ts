/**
 * Experiment (SEMTREE-VIEW.md, spec draft 8.18a): a social-DNA `VIEW` tree compiled to WE's template
 * format, so WE's existing renderer draws it. No new renderer: the VIEW's ASK becomes a hoisted
 * `$queries` entry, its layout becomes nodes of WE's catalog, `CAN` becomes a `can()` gate and
 * `INVOKE` the `scope.invoke` bag action that sends the INVOKE the CAN answer carries.
 *
 * ```
 * VIEW( NAME, ?DESCRIPTION, ASK( SEMTREX, ?LIVE ), LAYOUT( <el> ) )
 * <el> := EL( TYPE, *PROP( NAME, VALUE | BIND ), ?EACH, ?CAN op, *ON( EVENT, INVOKE op ), *<el> | TEXT | BIND )
 * ```
 *
 * The ASK subset compiled here: `/SHAPE(<cap:FIELD>, <cap:FIELD?>, <cap:FIELD="v">, FIELD="v", …){order:±f,limit:n}`.
 * Anything else is refused (thrown) rather than half-compiled.
 */
import { get, type Tree } from '@ad4m-spec/core';

type Json = Record<string, unknown>;

export interface CompiledView {
  template: Json;
  /** The shape the view reads (`Poll` for `/POLL`). */
  shape: string;
  /** capture name → field name */
  captures: Record<string, string>;
}

const kids = (tree: Tree, symbol?: string) => (tree.children ?? []).filter((c) => !symbol || c.symbol === symbol);
const one = (tree: Tree, symbol: string) => kids(tree, symbol)[0];

/** `POLL` → `Poll`; `MY_SHAPE` → `MyShape`. The shape's declared name wins when given. */
const shapeNameOf = (sym: string) =>
  sym
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
/** `QUESTION` → `question`, `CREATED_AT` → `createdAt`. */
const fieldOf = (sym: string) => {
  const s = shapeNameOf(sym);
  return s.charAt(0).toLowerCase() + s.slice(1);
};

interface Ask {
  shapeSym: string;
  captures: Record<string, string>;
  where: Json;
  order?: Json;
  limit?: number;
}

/** The ASK subset above, parsed. */
export function parseViewAsk(semtrex: string, names: Record<string, string> = {}): Ask {
  const m = /^\/([A-Z_][A-Z0-9_]*)(?:\((.*)\))?(?:\{([^}]*)\})?$/.exec(semtrex.trim());
  if (!m) throw new Error(`VIEW/ASK: not a /SHAPE(…) pattern: ${semtrex}`);
  const [, shapeSym, body = '', annot = ''] = m;
  const field = (sym: string) => names[sym] ?? fieldOf(sym);
  const captures: Record<string, string> = {};
  const where: Json = {};
  const lit = (v: string) => (v.startsWith('"') ? v.slice(1, -1) : Number(v));
  for (const raw of body ? body.split(',').map((x) => x.trim()) : []) {
    const cap = /^<(\w+):([A-Z_][A-Z0-9_]*)(\?)?(?:=("[^"]*"|-?\d+(?:\.\d+)?))?>$/.exec(raw);
    const test = /^([A-Z_][A-Z0-9_]*)=("[^"]*"|-?\d+(?:\.\d+)?)$/.exec(raw);
    if (cap) {
      captures[cap[1]] = field(cap[2]);
      if (cap[4] !== undefined) where[field(cap[2])] = lit(cap[4]);
    } else if (test) where[field(test[1])] = lit(test[2]);
    else throw new Error(`VIEW/ASK: not compiled to a template query: ${raw}`);
  }
  const ask: Ask = { shapeSym, captures, where };
  for (const kv of annot ? annot.split(',').map((x) => x.trim()) : []) {
    const [k, v] = kv.split(':').map((x) => x.trim());
    if (k === 'order')
      ask.order = { [field(v.replace(/^[+-]/, '').toUpperCase())]: v.startsWith('-') ? 'desc' : 'asc' };
    else if (k === 'limit') ask.limit = Number(v);
    else throw new Error(`VIEW/ASK: annotation ${k} not compiled`);
  }
  return ask;
}

/** Compile a VIEW tree to a WE template (a whole space template: one route, `/`). */
export function compileSemtreeView(view: Tree, opts: { shapeName?: string; icon?: string } = {}): CompiledView {
  if (view.symbol !== 'VIEW') throw new Error(`not a VIEW: ${view.symbol}`);
  const name = String(get(view, 'NAME') ?? 'View');
  const askTree = one(view, 'ASK');
  const semtrex = askTree && get(askTree, 'SEMTREX');
  if (typeof semtrex !== 'string') throw new Error('VIEW: ASK( SEMTREX ) is required');
  const ask = parseViewAsk(semtrex);
  const shape = opts.shapeName ?? shapeNameOf(ask.shapeSym);
  const live = !!one(askTree, 'LIVE');
  const layout = one(view, 'LAYOUT')?.children?.[0];
  if (!layout) throw new Error('VIEW: LAYOUT( EL ) is required');

  const bindExpr = (capture: string, inEach: boolean): Json => {
    if (!inEach) throw new Error(`VIEW: BIND "${capture}" outside an EACH binds nothing`);
    if (capture === '$id') return { $: 'row.id' };
    const f = ask.captures[capture];
    if (!f) throw new Error(`VIEW: BIND "${capture}" is not a capture of the ASK`);
    return { $: `row.${f}` };
  };

  const el = (node: Tree, inEach: boolean): unknown => {
    if (node.symbol === 'TEXT') return String(node.value ?? '');
    if (node.symbol === 'BIND') return bindExpr(String(node.value), inEach);
    if (node.symbol !== 'EL') throw new Error(`VIEW: ${node.symbol} is not a layout element`);
    const each = !!one(node, 'EACH');
    const bound = inEach || each;
    const props: Json = {};
    for (const p of kids(node, 'PROP')) {
      const key = String(get(p, 'NAME'));
      const b = get(p, 'BIND');
      props[key] = b !== undefined ? bindExpr(String(b), bound) : get(p, 'VALUE');
    }
    for (const on of kids(node, 'ON')) {
      const ev = String(get(on, 'EVENT') ?? 'click');
      const op = get(on, 'INVOKE');
      if (!bound) throw new Error(`VIEW: INVOKE "${String(op)}" needs a record (inside an EACH)`);
      props[`on${ev.charAt(0).toUpperCase()}${ev.slice(1)}`] = {
        $invoke: 'scope.invoke',
        args: [`${shape}.${String(op)}`, { $: 'row' }],
      };
    }
    const children = kids(node)
      .filter((c) => ['EL', 'TEXT', 'BIND'].includes(c.symbol))
      .map((c) => el(c, bound));
    let out: Json = {
      type: String(get(node, 'TYPE')),
      ...(Object.keys(props).length ? { props } : {}),
      ...(children.length ? { children } : {}),
    };
    const can = get(node, 'CAN');
    if (can !== undefined) {
      if (!bound) throw new Error(`VIEW: CAN "${String(can)}" needs a record (inside an EACH)`);
      out = {
        type: '$if',
        props: { condition: { $: `can({ action: '${shape}.${String(can)}', record: row })` }, then: out },
      };
    }
    if (each) out = { type: '$each', props: { items: { $: 'local.rows' }, as: 'row' }, children: [out] };
    return out;
  };

  const rowsQuery: Json = {
    entity: shape,
    ...(Object.keys(ask.where).length ? { where: ask.where } : {}),
    ...(ask.order ? { order: ask.order } : {}),
    ...(ask.limit ? { limit: ask.limit } : {}),
    ...(live ? { subscribe: true } : {}),
  };

  const route = {
    path: '/',
    type: 'Column',
    props: { width: '100%', flex: '1', p: '600', gap: '400' },
    $queries: { rows: rowsQuery },
    children: [el(layout, false)],
  };

  return {
    shape,
    captures: ask.captures,
    template: {
      schemaVersion: 1,
      id: `semtree-view-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      meta: {
        name,
        description: String(get(view, 'DESCRIPTION') ?? `Compiled from a semtree VIEW (${semtrex})`),
        icon: opts.icon ?? 'list',
      },
      type: 'Column',
      props: { bg: 'page', width: '100%', minHeight: '100%' },
      children: [{ type: '$routes' }],
      routes: [route],
    },
  };
}
