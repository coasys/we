/* eslint-disable @typescript-eslint/no-explicit-any -- the AD4M client is imported dynamically, untyped (no @coasys/ad4m dependency) */
/**
 * The real-executor lane's connection: an `Ad4mClient` against an AD4M executor the caller
 * already started (`AD4M_REAL=1`, `AD4M_URL`, `AD4M_TOKEN`). Nothing here starts or stops an
 * executor — see ad4m's tests/js `startExecutor` for the recipe (temp data dir, admin
 * credential, `--run-holochain false` is enough for local perspectives).
 *
 * The client is loaded from `AD4M_CLIENT` (default: a sibling ad4m checkout's `core/lib`), so
 * the backend package keeps no `@coasys/ad4m` dependency.
 */
import { pathToFileURL } from 'node:url';

export const REAL = process.env.AD4M_REAL === '1';

let clientP: Promise<{ client: any; did: string }> | undefined;

export function realClient(): Promise<{ client: any; did: string }> {
  clientP ??= (async () => {
    const lib = process.env.AD4M_CLIENT ?? '/home/data/code/ad4m/core/lib/index.js';
    const { Ad4mClient } = await import(pathToFileURL(lib).href);
    const client = new Ad4mClient(process.env.AD4M_URL ?? 'http://127.0.0.1:27311', process.env.AD4M_TOKEN ?? '');
    const status = await client.agent.status();
    if (!status.isInitialized) await client.agent.generate('passphrase');
    else if (!status.isUnlocked) await client.agent.unlock('passphrase');
    const me = await client.agent.me();
    return { client, did: me.did as string };
  })();
  return clientP;
}

/**
 * The executor names a class by its target class's local name (`we://root` → `root`,
 * shacl_parser `class_name_of`) and insists the shape URI ends with `<class>Shape`; the adapter
 * names it by the spec NAME (`AgentSettings`). This bridge sits between the adapter and the
 * real `PerspectiveProxy` and translates at every call that carries a class name — a harness
 * stop-gap so the rest of the suite can run; the adapter should own this mapping (REPORT.md).
 */
export function classNameBridge(proxy: any): any {
  const toCls = new Map<string, string>();
  const toName = new Map<string, string>();
  const local = (iri: string) => iri.replace(/^.*[/#:]/, '');
  const c = (n: string) => toCls.get(n) ?? n;
  const n = (cl: string) => toName.get(cl) ?? cl;
  const cn = (x: string | string[]) => (Array.isArray(x) ? x.map(c) : c(x));
  const learn = (json: any) => {
    const uri: string = json.node_shape_uri ?? '';
    const name = local(uri)
      .replace(/Shape$/, '')
      .split('__')[0];
    const cls = local(json.target_class);
    if (name && cls) {
      toCls.set(name, cls);
      toName.set(cls, name);
    }
    return { name, cls };
  };
  const rowsBack = (res: any) => {
    for (const r of res?.instances ?? [])
      if (typeof r?.__subjectClass === 'string') r.__subjectClass = n(r.__subjectClass);
    return res;
  };
  const client = new Proxy(proxy.client, {
    get(target, prop) {
      if (prop === 'subscribe') {
        return (uuid: string, q: any, o?: any) =>
          target
            .subscribe(uuid, 'className' in q ? { ...q, className: cn(q.className) } : q, o)
            .then((s: any) => ({ ...s, result: rowsBack(s.result) }));
      }
      if (prop === 'onQueryUpdate')
        return (cb: any) =>
          target.onQueryUpdate((u: any) => {
            if (u?.result) rowsBack(u.result);
            for (const r of u?.upsert ?? []) if (r?.__subjectClass) r.__subjectClass = n(r.__subjectClass);
            cb(u);
          });
      if (prop === 'resyncSubscription')
        return (a: string, b: string) =>
          target.resyncSubscription(a, b).then((r: any) => ({ ...r, result: rowsBack(r.result) }));
      const v = (target as any)[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const bridged: any = {
    get uuid() {
      return proxy.uuid;
    },
    client,
    modelQuery: (cls: any, q: string, o?: any) => proxy.modelQuery(cn(cls), q, o).then(rowsBack),
    mutate: (ops: any[], o?: any) =>
      proxy.mutate(
        ops.map((op) => ({ ...op, class: c(op.class) })),
        o,
      ),
    registerShapes: (shapes: any[]) => {
      const jsons = shapes.map((s) => s.toJSON());
      for (const j of jsons) learn(j);
      const fixed = jsons.map((j) => {
        const { name, cls } = learn(j);
        const ns = (j.node_shape_uri as string).slice(
          0,
          (j.node_shape_uri as string).length - local(j.node_shape_uri).length,
        );
        const props = (j.properties ?? []).map((p: any) =>
          p.target_class_name
            ? {
                ...p,
                target_class_name: c(p.target_class_name),
                class: `${ns}${p.target_class_name}${toCls.has(p.target_class_name) && c(p.target_class_name) !== p.target_class_name ? `__${c(p.target_class_name)}` : ''}Shape`,
              }
            : p,
        );
        return {
          ...j,
          properties: props,
          node_shape_uri: name === cls ? j.node_shape_uri : `${ns}${name}__${cls}Shape`,
        };
      });
      return proxy.registerShapes(fixed.map((j) => ({ toJSON: () => j })));
    },
    shapes: async (names?: string[]) => {
      const out = await proxy.shapes(names?.map(c));
      return out.map((r: any) => {
        const j = r.shape.toJSON();
        const uri = (j.node_shape_uri as string | undefined)?.replace(/__[^/#:]*Shape$/, 'Shape');
        const fixed = {
          ...j,
          node_shape_uri: uri,
          properties: (j.properties ?? []).map((p: any) =>
            p.target_class_name ? { ...p, target_class_name: n(p.target_class_name) } : p,
          ),
        };
        learn({ node_shape_uri: j.node_shape_uri, target_class: j.target_class });
        return { ...r, name: n(r.name), shape: { toJSON: () => fixed } };
      });
    },
    subjectClassesOf: async (uris: string[]) => {
      const res = await proxy.subjectClassesOf(uris);
      return Object.fromEntries(Object.entries(res).map(([k, v]) => [k, (v as string[]).map(n)]));
    },
  };
  for (const m of [
    'sdnaFlows',
    'getFlow',
    'addFlow',
    'proposeFlowTransition',
    'acceptFlowProposal',
    'rejectFlowProposal',
    'flowStates',
  ]) {
    bridged[m] = (...a: any[]) => proxy[m](...a);
  }
  // SIGNAL lives on the perspective's NeighbourhoodProxy, not on the PerspectiveProxy.
  for (const m of ['sendSignalU', 'sendBroadcastU', 'addSignalHandler', 'removeSignalHandler']) {
    bridged[m] = (...a: any[]) => proxy.getNeighbourhoodProxy()[m](...a);
  }
  return bridged;
}
