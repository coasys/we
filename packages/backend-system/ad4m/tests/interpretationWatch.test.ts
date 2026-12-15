/**
 * Registering a standing watch, and not registering it again.
 *
 * `write_processor` overwrites a processor's scalars but ADDS its class links, one copy per class
 * per registration, under whoever registered. So once a second member (or the same client twice)
 * has registered, the config holds every class twice. The adapter read those copies as a list and
 * compared it with the wanted set, found `[A, A, B, B]` unequal to `[A, B]`, deleted the whole config
 * and registered again — which added more copies. Every `watch` did that, and two `watch` calls for
 * one id ran at once, each removing the same links (the second failing "Link not found"). On staging
 * that was ~940 link removals and ~46 re-registrations in seven minutes from one client, each churning
 * every live query in the space.
 *
 * Pinned here: copies from several authors read as one set; a config that already says what the
 * watch wants is left alone; a different one is still replaced; a changed setting is rewritten in
 * place rather than by deleting; two concurrent calls for one watch make one registration.
 */
import {
  createAd4mInterpretationPort,
  registerEntity,
  SEMANTIC_DEDUP_THRESHOLD,
  unregisterEntity,
} from '@we/backend-ad4m';
import { getEntity, getEntityTargetClass } from '@we/entities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EventBlock, Relationship, TaskBlock } from '../src/entities';

const MODELS = { TaskBlock, EventBlock, Relationship };
beforeAll(() => {
  for (const [name, model] of Object.entries(MODELS)) registerEntity(name, model as never);
});
afterAll(() => {
  for (const name of Object.keys(MODELS)) unregisterEntity(name);
});

const WATCH = 'we-call-root';
const NODE = `ad4m://autoprocessor/${WATCH}`;
const CLASS = 'ad4m://interpretation_class';
const MINT_SCOPES = 'ad4m://mint_scopes';

/** The scalar paths `write_processor` writes through its setters, keyed by the field it takes. */
const SCALARS: Record<string, string> = {
  sourceScopeQuery: 'ad4m://source_scope_query',
  basePrefix: 'ad4m://base_prefix',
  debounceMs: 'ad4m://debounce_ms',
  batchMin: 'ad4m://batch_min',
  batchMax: 'ad4m://batch_max',
  maxWaitMs: 'ad4m://max_wait_ms',
  claimTtlMs: 'ad4m://claim_ttl_ms',
  emitDebugEvents: 'ad4m://emit_debug_events',
  dedupStrategyJson: 'ad4m://dedup_strategy',
};

const literal = (value: unknown) => `literal:string:${encodeURIComponent(String(value))}`;
const targetOf = (name: string) => getEntityTargetClass(getEntity(name) as never) as string;

type FakeLink = { author: string; data: { source: string; predicate: string; target: string } };

/**
 * A perspective that stores links the way the executor does for a processor: scalars replaced on
 * every registration, class links added. `remove` refuses a link that is not there, as the
 * executor's `removeLink` does. `removeAutoProcessor` deletes every link sourced at the processor
 * node in one call and answers whether there was anything, as `remove_processor` does — and leaves
 * the processor's `InterpretationRun` nodes, which point AT the node rather than from it.
 */
function perspective(agent = 'did:me', foreign: Record<string, string> = {}) {
  let links: FakeLink[] = [];
  const calls = { get: 0, byTarget: 0, add: 0, remove: 0, failedRemove: 0, removeProcessor: 0, addLinks: 0 };
  /** Every config `addAutoProcessor` was given, as given. */
  const configs: Record<string, unknown>[] = [];
  const order: string[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const register = (author: string, config: Record<string, unknown>) => {
    for (const [field, predicate] of Object.entries(SCALARS)) {
      if (config[field] === undefined) continue;
      links = links.filter((l) => !(l.data.source === NODE && l.data.predicate === predicate));
      links.push({ author, data: { source: NODE, predicate, target: literal(config[field]) } });
    }
    for (const cls of config.interpretationClasses as string[]) {
      links.push({ author, data: { source: NODE, predicate: CLASS, target: `literal:string:${cls}` } });
    }
    // A collection, like the classes: a registration adds to it rather than replacing it.
    for (const scope of (config.mintScopes ?? []) as unknown[]) {
      links.push({ author, data: { source: NODE, predicate: MINT_SCOPES, target: literal(JSON.stringify(scope)) } });
    }
  };
  const handle = {
    uuid: 'p1',
    on: (event: string, cb: (e: unknown) => void) => {
      listeners.set(event, cb);
      return () => listeners.delete(event);
    },
    // The registry as the executor answers it: by name or by target class. WE's own classes come
    // from their models; `foreign` holds the classes another app registered.
    shapes: async (keys?: string[]) =>
      [
        ...Object.keys(MODELS).map((name) => ({ name, shape: { targetClass: targetOf(name) }, hash: '' })),
        ...Object.entries(foreign).map(([name, targetClass]) => ({ name, shape: { targetClass }, hash: '' })),
      ].filter(({ name, shape }) => !keys || keys.includes(name) || keys.includes(shape.targetClass)),
    get: async (query: { source?: string; predicate?: string; target?: string }) => {
      calls.get += 1;
      if (query.target !== undefined) calls.byTarget += 1;
      // A real read yields the event loop; so does this one, so concurrent callers interleave.
      await new Promise((resolve) => setTimeout(resolve, 0));
      // The executor converts a wire-form target itself, for every literal form, so equality here.
      return links.filter(
        (l) =>
          (!query.source || l.data.source === query.source) &&
          (!query.predicate || l.data.predicate === query.predicate) &&
          (query.target === undefined || l.data.target === query.target),
      );
    },
    remove: async (link: FakeLink) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const at = links.indexOf(link);
      if (at < 0) {
        calls.failedRemove += 1;
        throw new Error('Link not found');
      }
      calls.remove += 1;
      links.splice(at, 1);
    },
    removeAutoProcessor: async (processorId: string) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      calls.removeProcessor += 1;
      order.push('removeAutoProcessor');
      const node = `ad4m://autoprocessor/${processorId}`;
      const had = links.some((l) => l.data.source === node);
      links = links.filter((l) => l.data.source !== node);
      return had;
    },
    addAutoProcessor: async (config: Record<string, unknown>) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      calls.add += 1;
      order.push('addAutoProcessor');
      configs.push(config);
      register(agent, config);
      return config.processorId;
    },
    add: async (link: { data: FakeLink['data'] } | FakeLink['data']) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      links.push({ author: agent, data: 'data' in link ? link.data : link });
    },
    addLinks: async (batch: { source: string; predicate: string; target: string }[]) => {
      calls.addLinks += 1;
      for (const link of batch) {
        links.push({ author: agent, data: { source: link.source, predicate: link.predicate, target: link.target } });
      }
    },
    setSingleTarget: async (link: FakeLink['data']) => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      links = links.filter((l) => !(l.data.source === link.source && l.data.predicate === link.predicate));
      links.push({ author: agent, data: { source: link.source, predicate: link.predicate, target: link.target } });
    },
    getSingleTarget: async (query: { source: string; predicate: string }) =>
      links.find((l) => l.data.source === query.source && l.data.predicate === query.predicate)?.data.target,
  };
  return {
    handle: handle as never,
    calls,
    configs,
    /** The mint scopes the processor node holds, decoded. */
    scopes: () =>
      links
        .filter((l) => l.data.predicate === MINT_SCOPES)
        .map((l) => JSON.parse(decodeURIComponent(l.data.target.slice(15))) as { id: string; predicate: string }),
    linksOf: (target: string) => links.filter((l) => l.data.target === target).map((l) => l.data),
    /** Emit an executor event the way the real stream does — the listener's work is async. */
    emit: async (event: Record<string, unknown>) => {
      listeners.get('auto-processor-event')?.(event);
      // The listener parents in a promise chain of perspective calls; let it run.
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
    /** The processor calls in the order they were made. */
    order,
    /** A run the processor wrote: a node pointing at the config, which removal must not touch. */
    addRun: (run: string) =>
      links.push({ author: agent, data: { source: run, predicate: 'ad4m://interp/processor', target: NODE } }),
    linksFrom: (source: string) => links.filter((l) => l.data.source === source).length,
    linksTo: (target: string) => links.filter((l) => l.data.target === target).length,
    /** Another member registering, as their own client would. */
    registerAs: register,
    classes: () => links.filter((l) => l.data.predicate === CLASS).map((l) => l.data.target),
    scalar: (field: string) => links.find((l) => l.data.predicate === SCALARS[field])?.data.target,
  };
}

const request = (classes: string[], extra: Record<string, unknown> = {}) => ({
  watchId: WATCH,
  classes,
  parent: { id: 'we://collection/root', relation: 'children', entity: 'CollectionBlock' },
  provenance: { id: 'we://collection/root', relation: 'extracted', entity: 'CollectionBlock' },
  ...extra,
});

/** What one registration looks like once it has landed, read back off a fake. */
async function registeredOnce(p: ReturnType<typeof perspective>) {
  const port = createAd4mInterpretationPort(() => 'did:me');
  await port.watch!(p.handle, request(['TaskBlock', 'EventBlock', 'Relationship']) as never);
  return port;
}

describe('a standing watch', () => {
  it('reads the same classes from several members as one set, and leaves it alone', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    // A second member registers the same watch: every class link now exists twice.
    const scalars = Object.fromEntries(
      Object.keys(SCALARS)
        .filter((f) => p.scalar(f) !== undefined)
        .map((f) => [f, decodeURIComponent(p.scalar(f)!.slice(15))]),
    );
    p.registerAs('did:peer', {
      ...scalars,
      interpretationClasses: ['TaskBlock', 'EventBlock', 'Relationship'].map(targetOf),
      mintScopes: p.scopes(),
    });
    expect(p.classes()).toHaveLength(6);
    const before = { ...p.calls };

    await port.watch!(p.handle, request(['TaskBlock', 'EventBlock', 'Relationship']) as never);

    expect(p.calls.remove - before.remove).toBe(0);
    expect(p.calls.add - before.add).toBe(0);
    expect(p.classes()).toHaveLength(6);
  });

  it('does nothing but read when the config already says what the watch wants', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    const before = { ...p.calls };

    await port.watch!(p.handle, request(['Relationship', 'TaskBlock', 'EventBlock']) as never);

    expect(p.calls.remove - before.remove).toBe(0);
    expect(p.calls.add - before.add).toBe(0);
    expect(p.calls.get - before.get).toBe(1);
  });

  it('still replaces the config when the classes differ', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    const before = { ...p.calls };

    await port.watch!(p.handle, request(['TaskBlock']) as never);

    // One batched removal, then the registration — never a link at a time.
    expect(p.calls.remove - before.remove).toBe(0);
    expect(p.calls.removeProcessor - before.removeProcessor).toBe(1);
    expect(p.calls.add - before.add).toBe(1);
    expect(p.order.slice(-2)).toEqual(['removeAutoProcessor', 'addAutoProcessor']);
    expect(p.classes()).toEqual([`literal:string:${targetOf('TaskBlock')}`]);
  });

  it('rewrites a changed setting in place, without deleting the config', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    const before = { ...p.calls };

    await port.watch!(p.handle, request(['TaskBlock', 'EventBlock', 'Relationship'], { batchMax: 40 }) as never);

    expect(p.calls.remove - before.remove).toBe(0);
    expect(p.calls.add - before.add).toBe(1);
    expect(p.scalar('batchMax')).toBe(literal(40));
  });

  it('runs two concurrent calls for one watch one after the other, registering once', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    const before = { ...p.calls };

    await Promise.all([
      port.watch!(p.handle, request(['TaskBlock']) as never),
      port.watch!(p.handle, request(['TaskBlock']) as never),
    ]);

    expect(p.calls.failedRemove).toBe(0);
    expect(p.calls.add - before.add).toBe(1);
    expect(p.classes()).toEqual([`literal:string:${targetOf('TaskBlock')}`]);
  });
});

describe('semantic retrieval and dedup', () => {
  const strategy = JSON.stringify({ kind: 'semantic', model: 'embed-1', threshold: SEMANTIC_DEDUP_THRESHOLD });
  const all = ['TaskBlock', 'EventBlock', 'Relationship'];

  it('hands the executor a semantic strategy for its default embedding model', async () => {
    const p = perspective();
    await createAd4mInterpretationPort(
      () => 'did:me',
      async () => 'embed-1',
    ).watch!(p.handle, request(all) as never);

    expect(p.configs[0].dedupStrategyJson).toBe(strategy);
    expect(JSON.parse(p.configs[0].dedupStrategyJson as string)).toEqual({
      kind: 'semantic',
      model: 'embed-1',
      threshold: 0.92,
    });
  });

  it('leaves the field off when the executor has no embedding model, or cannot say', async () => {
    const none = perspective();
    await createAd4mInterpretationPort(
      () => 'did:me',
      async () => undefined,
    ).watch!(none.handle, request(all) as never);
    expect('dedupStrategyJson' in none.configs[0]).toBe(false);

    const failing = perspective();
    await createAd4mInterpretationPort(
      () => 'did:me',
      async () => {
        throw new Error('no ai access');
      },
    ).watch!(failing.handle, request(all) as never);
    expect('dedupStrategyJson' in failing.configs[0]).toBe(false);
  });

  it('rewrites a watch registered before a model existed, in place, and then leaves it alone', async () => {
    const p = perspective();
    await registeredOnce(p);
    const port = createAd4mInterpretationPort(
      () => 'did:me',
      async () => 'embed-1',
    );
    const before = { ...p.calls };

    await port.watch!(p.handle, request(all) as never);
    expect(p.calls.removeProcessor - before.removeProcessor).toBe(0);
    expect(p.calls.add - before.add).toBe(1);
    expect(p.scalar('dedupStrategyJson')).toBe(literal(strategy));

    const settled = { ...p.calls };
    await port.watch!(p.handle, request(all) as never);
    expect(p.calls.add - settled.add).toBe(0);
  });

  it('rewrites a watch whose embedding model changed', async () => {
    const p = perspective();
    await createAd4mInterpretationPort(
      () => 'did:me',
      async () => 'embed-1',
    ).watch!(p.handle, request(all) as never);
    const before = { ...p.calls };

    await createAd4mInterpretationPort(
      () => 'did:me',
      async () => 'embed-2',
    ).watch!(p.handle, request(all) as never);

    expect(p.calls.add - before.add).toBe(1);
    expect(p.scalar('dedupStrategyJson')).toBe(
      literal(JSON.stringify({ kind: 'semantic', model: 'embed-2', threshold: SEMANTIC_DEDUP_THRESHOLD })),
    );
  });

  it('carries the strategy through a re-registration that changes the classes', async () => {
    const p = perspective();
    const port = createAd4mInterpretationPort(
      () => 'did:me',
      async () => 'embed-1',
    );
    await port.watch!(p.handle, request(all) as never);

    await port.watch!(p.handle, request(['TaskBlock']) as never);

    expect(p.calls.removeProcessor).toBe(1);
    expect(p.configs[1].dedupStrategyJson).toBe(strategy);
  });
});

describe('a watch asks the executor to link what it creates', () => {
  it('hands over the parent scope and the provenance scope', async () => {
    const p = perspective();
    await registeredOnce(p);

    const scopes = p.configs[0].mintScopes as { id: string; predicate: string }[];
    expect(scopes).toHaveLength(2);
    expect(scopes.map((s) => s.id)).toEqual(['we://collection/root', 'we://collection/root']);
    // The predicates the caller's relations resolve to, and two different ones.
    expect(new Set(scopes.map((s) => s.predicate)).size).toBe(2);
    expect(scopes.every((s) => s.predicate.includes('://'))).toBe(true);
  });

  it('hands over only the parent scope when no conversation is named', async () => {
    const p = perspective();
    await createAd4mInterpretationPort(() => 'did:me').watch!(
      p.handle,
      request(['TaskBlock'], { provenance: undefined }) as never,
    );

    expect(p.configs[0].mintScopes).toEqual([{ id: 'we://collection/root', predicate: expect.any(String) }]);
  });

  it('replaces a processor registered before mint scopes existed', async () => {
    const p = perspective();
    const first = await registeredOnce(p);
    const scopes = p.scopes();
    // The same processor as an older client left it: every setting right, no scopes.
    await first.unwatch!(p.handle, WATCH);
    const scalars = Object.fromEntries(Object.keys(SCALARS).map((f) => [f, (p.configs[0] as never)[f]]));
    p.registerAs('did:peer', {
      ...scalars,
      interpretationClasses: ['TaskBlock', 'EventBlock', 'Relationship'].map(targetOf),
    });
    expect(p.scopes()).toEqual([]);
    const before = { ...p.calls };

    await first.watch!(p.handle, request(['TaskBlock', 'EventBlock', 'Relationship']) as never);

    expect(p.calls.removeProcessor - before.removeProcessor).toBe(1);
    expect(p.calls.add - before.add).toBe(1);
    expect(p.scopes()).toEqual(scopes);
  });

  it('replaces a processor whose scopes name another place', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    const before = { ...p.calls };

    await port.watch!(
      p.handle,
      request(['TaskBlock', 'EventBlock', 'Relationship'], {
        parent: { id: 'we://collection/elsewhere', relation: 'children', entity: 'CollectionBlock' },
      }) as never,
    );

    expect(p.calls.removeProcessor - before.removeProcessor).toBe(1);
    expect(p.scopes().map((s) => s.id)).toContain('we://collection/elsewhere');
    expect(p.scopes()).toHaveLength(2);
  });
});

describe('stopping a standing watch', () => {
  it('removes the whole config in one call, not a link at a time, and keeps the runs', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    p.addRun('ad4m://interp/run-1');
    expect(p.linksFrom(NODE)).toBeGreaterThan(1);
    const before = { ...p.calls };

    await port.unwatch!(p.handle, WATCH);

    expect(p.calls.removeProcessor - before.removeProcessor).toBe(1);
    expect(p.calls.remove - before.remove).toBe(0);
    expect(p.calls.get - before.get).toBe(0);
    expect(p.linksFrom(NODE)).toBe(0);
    // The run is the processed-turn cursor: a watch registered again under this id resumes from it.
    expect(p.linksTo(NODE)).toBe(1);
  });

  it('is quiet when there is no processor to stop', async () => {
    const p = perspective();
    const port = createAd4mInterpretationPort(() => 'did:me');

    await expect(port.unwatch!(p.handle, WATCH)).resolves.toBeUndefined();
    await expect(port.unwatch!(p.handle, 'never-registered')).resolves.toBeUndefined();

    expect(p.calls.removeProcessor).toBe(2);
    expect(p.calls.remove).toBe(0);
  });
});

describe('a pass that outlives its watch', () => {
  // Made by this conversation's pass, so the executor linked it: nothing is written here.
  const MADE = `we://interpreted/${encodeURIComponent('we://collection/root')}/a-record`;
  // Matched by the pass, not made by it: the executor does not parent an existing record.
  const BASE = 'we://task/matched';
  const OTHER = 'we://task/also-matched';

  it('still files what it matched when `processed` lands after `unwatch`', async () => {
    /*
      The last pass of a call very often settles after everybody has hung up. If `unwatch` drops
      where the pass files, the `processed` event that lands next is dropped with it.
    */
    const p = perspective();
    const port = await registeredOnce(p);
    await port.unwatch!(p.handle, WATCH);

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE] });

    // Containment under the watch's parent, and provenance back to the conversation.
    expect(p.linksTo(BASE)).toBe(2);
  });

  it('still files when `processed` lands on a new session, after a reload', async () => {
    const p = perspective();
    await registeredOnce(p);

    // A new port, as a reloaded page builds: its map is empty, the graph keeps the filing.
    const reloaded = createAd4mInterpretationPort(() => 'did:me');
    await reloaded.observe!(p.handle, () => {});
    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE] });

    expect(p.linksTo(BASE)).toBe(2);
  });

  it('writes nothing for a record the pass made, because the executor linked it', async () => {
    const p = perspective();
    await registeredOnce(p);

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [MADE] });

    expect(p.linksTo(MADE)).toBe(0);
    expect(p.calls.byTarget).toBe(0);
    expect(p.calls.addLinks).toBe(0);
  });

  it('files a matched record once: the parent link and the recognised one, then nothing', async () => {
    const p = perspective();
    await createAd4mInterpretationPort(() => 'did:me').watch!(
      p.handle,
      request(['TaskBlock'], {
        recognised: { id: 'we://collection/root', relation: 'recognised', entity: 'CollectionBlock' },
      }) as never,
    );
    const [parent, provenance] = p.scopes();
    const recognised = p.linksOf(BASE);
    expect(recognised).toEqual([]);

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE] });
    const filed = p.linksOf(BASE);
    expect(filed).toHaveLength(2);
    expect(filed).toContainEqual({ source: parent.id, predicate: parent.predicate, target: BASE });
    // The recognised link, not the one for what the conversation made.
    expect(filed.filter((l) => l.predicate === provenance.predicate)).toHaveLength(0);

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE] });
    expect(p.linksOf(BASE)).toHaveLength(2);
    expect(p.calls.addLinks).toBe(1);
  });

  it('looks each matched base up by its target, and writes the missing links in one batch', async () => {
    const p = perspective();
    await registeredOnce(p);
    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE] });
    const before = { ...p.calls };

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [BASE, OTHER, MADE] });

    // BASE and OTHER are matched; MADE is the executor's and is not looked up.
    expect(p.calls.byTarget - before.byTarget).toBe(2);
    expect(p.calls.addLinks - before.addLinks).toBe(1);
    expect(p.linksTo(BASE)).toBe(2);
    expect(p.linksTo(OTHER)).toBe(2);
    expect(p.linksTo(MADE)).toBe(0);
  });

  describe('a matched base in the single-colon literal form', () => {
    // Stored by the executor as an RDF literal, so it is only found by asking in the wire form.
    const LITERAL = 'literal:string:x';
    const watched = async (p: ReturnType<typeof perspective>) =>
      createAd4mInterpretationPort(() => 'did:me').watch!(
        p.handle,
        request(['TaskBlock'], {
          recognised: { id: 'we://collection/root', relation: 'recognised', entity: 'CollectionBlock' },
        }) as never,
      );

    it('is filed once when it has no links yet', async () => {
      const p = perspective();
      await watched(p);

      await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [LITERAL] });

      expect(p.linksTo(LITERAL)).toBe(2);
      expect(p.calls.addLinks).toBe(1);
    });

    it('gets no new link on a repeated pass when its links already exist', async () => {
      const p = perspective();
      await watched(p);
      await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [LITERAL] });
      const before = { ...p.calls };

      await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [LITERAL] });
      await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:me', bases: [LITERAL] });

      expect(p.linksTo(LITERAL)).toBe(2);
      expect(p.calls.addLinks - before.addLinks).toBe(0);
    });
  });

  it('does not file another agent’s pass, whatever the graph says', async () => {
    const p = perspective();
    const port = await registeredOnce(p);
    await port.unwatch!(p.handle, WATCH);

    await p.emit({ step: 'processed', processorId: WATCH, agentDid: 'did:peer', bases: [BASE] });

    expect(p.linksTo(BASE)).toBe(0);
  });
});

describe('a class the space already had', () => {
  it('watches it by the target class its SHACL names, with no WE model behind it', async () => {
    const p = perspective('did:me', { DiscussionTopic: 'conv://DiscussionTopic' });
    await createAd4mInterpretationPort(() => 'did:me').watch!(
      p.handle,
      request(['TaskBlock', 'DiscussionTopic']) as never,
    );
    expect(p.classes()).toEqual([`literal:string:${targetOf('TaskBlock')}`, 'literal:string:conv://DiscussionTopic']);
  });

  it('still refuses a name with neither a model nor a target class', async () => {
    const p = perspective('did:me', { Broken: '' });
    await expect(
      createAd4mInterpretationPort(() => 'did:me').watch!(p.handle, request(['Broken']) as never),
    ).rejects.toThrow('no schema named "Broken"');
  });
});
