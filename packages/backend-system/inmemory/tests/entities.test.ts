/**
 * The core vocabulary, running on rows.
 *
 * These are the real `CORE_MANIFEST` entities — the same declaration the production adapter compiles
 * into decorated classes — compiled here into something backed by arrays. What the suite is
 * checking is that the declaration carries enough to *be* an entity: identity, declared starting
 * values, relations in both directions, and the query shapes stores actually issue.
 *
 * Where a manifest turns out to be missing something, this is where it shows up, because nothing
 * here can fall back on knowledge the production classes happen to encode.
 */
import { CORE_MANIFEST } from '@we/entities/manifest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { compileEntities } from '../src/entities';

const runtime = { selfId: () => 'did:test:me' };
const entities = compileEntities(CORE_MANIFEST, runtime);

const Space = entities.Space;
const Template = entities.Template;
const ImageBlock = entities.ImageBlock;
const AgentSettings = entities.AgentSettings;
const SignalType = entities.SignalType;
const Signal = entities.Signal;

let dataset: { id: string; tables: Record<string, unknown[]> };

beforeEach(() => {
  dataset = { id: 'ds-1', tables: {} };
});

describe('what the declaration is enough to build', () => {
  it('compiles every entity the manifest declares', () => {
    expect(Object.keys(entities).sort()).toEqual(Object.keys(CORE_MANIFEST.entities).sort());
  });

  it('gives a created entity identity and authorship without being told to', () => {
    // `author` is not a declared property — it is what any entity has by virtue of being written
    // by someone, and templates filter on it (`$me.did`). A backend that didn't supply it would
    // look fine until an ownership check silently matched nothing.
    return Space.create(dataset, { name: 'Test' }).then((space) => {
      expect(space.id).toBeTruthy();
      expect(space.author).toBe('did:test:me');
      expect(space.name).toBe('Test');
    });
  });

  it('starts fields at the values the manifest declares, and leaves the rest unset', async () => {
    const signalType = await SignalType.create(dataset, { name: 'Like' });
    // Declared in the manifest, so it must survive the round trip through a different backend.
    expect(signalType.rangeMax).toBe(1);
    expect(signalType.mode).toBe('toggle');
    expect(signalType.aggregate).toBe('count');

    // A field the manifest gives no default starts unset rather than as an invented `''` — the
    // distinction matters for `avatar`, where "" and "absent" render differently.
    const space = await Space.create(dataset, { name: 'Test' });
    expect(space.avatar).toBeUndefined();
    expect(space.discovery).toBe('hidden');

    const settings = await AgentSettings.create(dataset, {});
    expect(settings.currentTemplateId).toBe('default');
    expect(settings.useSpaceTemplate).toBe(true);
    expect(settings.globalSpaceJoined).toBe(false);
  });
});

describe('reading and writing', () => {
  it('finds by field, and returns null rather than throwing when nothing matches', async () => {
    await Space.create(dataset, { name: 'Alpha', uuid: 'a' });
    await Space.create(dataset, { name: 'Beta', uuid: 'b' });

    const found = await Space.findOne(dataset, { where: { uuid: 'b' } });
    expect(found?.name).toBe('Beta');
    expect(await Space.findOne(dataset, { where: { uuid: 'nope' } })).toBeNull();
  });

  it('persists an edit through save(), without needing the dataset again', async () => {
    const space = await Space.create(dataset, { name: 'Before' });
    (space as Record<string, unknown>).name = 'After';
    await (space as unknown as { save(): Promise<void> }).save();

    const reloaded = await Space.findOne(dataset, { where: { id: space.id as string } });
    expect(reloaded?.name).toBe('After');
  });

  it('deletes', async () => {
    const space = await Space.create(dataset, { name: 'Doomed' });
    await (space as unknown as { delete(): Promise<void> }).delete();
    expect(await Space.findAll(dataset)).toHaveLength(0);
  });

  it('orders and pages, in either dialect of `order`', async () => {
    await Space.create(dataset, { name: 'C' });
    await Space.create(dataset, { name: 'A' });
    await Space.create(dataset, { name: 'B' });

    const ascending = await Space.findAll(dataset, { order: { name: 'asc' } });
    expect(ascending.map((s) => s.name)).toEqual(['A', 'B', 'C']);

    // Stores written against the ORM use ASC/DESC; templates use the lowercase dialect.
    const descending = await Space.findAll(dataset, { order: { name: 'DESC' }, limit: 2 });
    expect(descending.map((s) => s.name)).toEqual(['C', 'B']);
  });

  it('carries only the selected fields, in the template dialect and the store one', async () => {
    await Space.create(dataset, { name: 'Alpha', uuid: 'a' });

    for (const query of [{ select: ['name'] }, { properties: ['name'] }]) {
      const [row] = (await Space.findAll(dataset, query)) as Record<string, unknown>[];
      expect(row.name).toBe('Alpha');
      expect(row.id).toBeDefined();
      expect(row).not.toHaveProperty('uuid');
    }
  });

  it('keeps datasets separate', async () => {
    const other = { id: 'ds-2', tables: {} };
    await Space.create(dataset, { name: 'Mine' });

    expect(await Space.findAll(other)).toHaveLength(0);
    expect(await Space.findAll(dataset)).toHaveLength(1);
  });
});

describe('relations', () => {
  it('hydrates a declared relation through include', async () => {
    const template = await Template.create(dataset, { name: 'Docs' });
    const shot = await ImageBlock.create(dataset, { src: 'inmemory://shot.png' });
    await (template as unknown as { addScreenshots(i: unknown): Promise<void> }).addScreenshots(shot);

    const [loaded] = await Template.findAll(dataset, { include: { screenshots: true } });
    const screenshots = loaded.screenshots as { src: string }[];
    expect(screenshots).toHaveLength(1);
    expect(screenshots[0].src).toBe('inmemory://shot.png');
  });

  it('reads a relation back without a query, and removes from it', async () => {
    const settings = await AgentSettings.create(dataset, {});
    const template = await Template.create(dataset, { name: 'Hidden' });
    const rel = settings as unknown as {
      addHiddenTemplates(t: unknown): Promise<void>;
      getHiddenTemplates(): Promise<{ name: string }[]>;
      removeHiddenTemplates(t: unknown): Promise<void>;
    };

    await rel.addHiddenTemplates(template);
    expect((await rel.getHiddenTemplates()).map((t) => t.name)).toEqual(['Hidden']);

    await rel.removeHiddenTemplates(template);
    expect(await rel.getHiddenTemplates()).toHaveLength(0);
  });

  it('counts a relation as a projection, the way a feed counts signals', async () => {
    const template = await Template.create(dataset, { name: 'Popular' });
    const add = (template as unknown as { addScreenshots(i: unknown): Promise<void> }).addScreenshots;
    await add.call(template, await ImageBlock.create(dataset, { src: 'a' }));
    await add.call(template, await ImageBlock.create(dataset, { src: 'b' }));

    const [row] = await Template.findAll(dataset, {
      include: { $shotCount: { from: 'screenshots', count: true } },
    });
    expect(row.$shotCount).toBe(2);
  });
});

/*
  A key this backend does not read used to be dropped without a word, so a read meant for another
  backend's names answered a different question — the way a field list sent as `select` to a backend
  reading `properties` brought back every field, and tests here passed. Refused now, with where it was.
*/
describe('what a read may say', () => {
  async function templateWithShot() {
    const template = await Template.create(dataset, { name: 'Docs' });
    const shot = await ImageBlock.create(dataset, { src: 'inmemory://shot.png', altText: 'A shot' });
    await (template as unknown as { addScreenshots(i: unknown): Promise<void> }).addScreenshots(shot);
  }

  it('refuses a key it does not read, at the top of a read and inside an include', async () => {
    await expect(Space.findAll(dataset, { deepQuery: true })).rejects.toThrow(/does not read deepQuery/);
    await expect(Template.findAll(dataset, { include: { screenshots: { linkStatus: 'shared' } } })).rejects.toThrow(
      /does not read include\.screenshots\.linkStatus/,
    );
    await expect(
      Template.findAll(dataset, { include: { $shotCount: { from: 'screenshots', count: true, offset: 2 } } }),
    ).rejects.toThrow(/does not read include\.\$shotCount\.offset/);
  });

  it('reads `properties` inside an include as it does at the top of a read', async () => {
    await templateWithShot();
    for (const screenshots of [{ select: ['src'] }, { properties: ['src'] }]) {
      const [loaded] = await Template.findAll(dataset, { include: { screenshots } });
      const [shot] = loaded.screenshots as Record<string, unknown>[];
      expect(shot.src).toBe('inmemory://shot.png');
      expect(shot).not.toHaveProperty('altText');
    }
  });

  it('accepts what a lowered read and the record contract carry that changes nothing here', async () => {
    await templateWithShot();
    // `subscribe` is in every lowered read; `polymorphic` asks for how this engine always reads.
    const [loaded] = await Template.findAll(dataset, {
      subscribe: false,
      include: { screenshots: { polymorphic: true } },
    });
    expect(loaded.screenshots as unknown[]).toHaveLength(1);
  });
});

describe('live queries', () => {
  it('opens on the current results, then makes a snapshot per change to that dataset', async () => {
    const live = Space.query(dataset, { order: { name: 'asc' } });
    const seen: { names: string[]; initial: boolean }[] = [];
    live.subscribe((s) => seen.push({ names: s.data!.results.map((r) => r.name as string), initial: s.initial }));

    expect((await live.first).results).toHaveLength(0);
    expect(seen).toEqual([{ names: [], initial: true }]);

    await Space.create(dataset, { name: 'New' });
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1]).toEqual({ names: ['New'], initial: false });

    live.dispose();
    await Space.create(dataset, { name: 'Later' });
    await Promise.resolve();
    expect(seen).toHaveLength(2);
  });

  it('makes no new snapshot for a write that leaves the result as it was', async () => {
    const live = Space.query(dataset, { where: { name: 'Nobody' } });
    await live.first;
    const opened = live.getSnapshot();
    await Space.create(dataset, { name: 'Somebody' });
    await new Promise((r) => setTimeout(r, 0));
    expect(live.getSnapshot()).toBe(opened);
    live.dispose();
  });
});

describe('failing loudly', () => {
  it('names the mistake when handed a ref instead of a handle', async () => {
    // The same confusion that cost this codebase five runtime bugs — a `DatasetRef` where a
    // handle belongs. Opaque handles mean types can't catch it, so the guard has to.
    await expect(Space.findAll({ id: 'ds-1', name: 'x' })).rejects.toThrow(/dataset handle/);
  });

  it('refuses a query shape the neutral IR cannot express, rather than answering a different one', async () => {
    await expect(Space.findAll(dataset, { offset: 5 })).rejects.toThrow(/offset/);
  });
});

describe("'' means empty, on this backend and in production", () => {
  /*
    The contract the two backends disagreed about for a release, in the direction that makes the
    suite lie: the production model's property setter returned early for `''` — so a clear was a no-op there —
    while this backend wrote it and read it back as empty. Every store test exercising a clear
    passed here and silently did nothing against a real executor, in the one suite whose header
    calls itself a conformance test.

    The production side is repaired (its adapter removes the property's links instead of skipping),
    so both now agree that `''` means empty. These pin *this* half of the agreement: what the
    reference implementation does is the definition, and a change to it has to be a deliberate one.
  */
  it('clears a property written as an empty string', async () => {
    const space = await Space.create(dataset, { name: 'Test', defaultTemplateId: 'Something' });

    await Space.update(dataset, space.id, { defaultTemplateId: '' });

    const [read] = await Space.findAll(dataset);
    expect(read.defaultTemplateId).toBe('');
  });

  it('clears through an instance save as well as through update', async () => {
    // Two write paths, one contract. `save()` is what the block layer's reconcile uses.
    await Space.create(dataset, { name: 'Test', defaultTemplateId: 'Something' });

    const [instance] = await Space.findAll(dataset);
    instance.defaultTemplateId = '';
    await instance.save();

    const [read] = await Space.findAll(dataset);
    expect(read.defaultTemplateId).toBe('');
  });

  it('leaves a field the update did not name alone', async () => {
    // The other half: clearing one property is not clearing the record.
    const space = await Space.create(dataset, { name: 'Test', defaultTemplateId: 'Something' });

    await Space.update(dataset, space.id, { defaultTemplateId: '' });

    const [read] = await Space.findAll(dataset);
    expect(read.name).toBe('Test');
  });
});

describe('retiring a signal type keeps what people gave', () => {
  /*
    The bug this is here to stop coming back.

    A `Signal` names its type by **record id** (`signalTypeId`), while every template resolves the
    type by slug at render time — `find(local.signalTypes, { slug: 'like' }).id`. Three consequences
    follow, and the middle one is the surprise:

    - Deleting the type removes no signals. They stay, naming an id nothing resolves.
    - Re-creating a type with the same slug does NOT bring them back, because the new record has a
      new id. "Delete it and add it back" therefore loses the history permanently.
    - So a cascade was proposed — sweep up every signal with that id. That destroys other members'
      reactions on one person's click, in a shared dataset every member can write to, irreversibly,
      and it cannot even be guaranteed: a peer offline during the sweep re-orphans immediately.

    `retired` is the reversible answer, and it is what `deleteShape` already does one layer up:
    the definition stops being offered, the instances keep their data.
  */
  it('leaves every signal in place, and keeps resolving the type behind them', async () => {
    const like = await SignalType.create(dataset, { name: 'Like', slug: 'like' });
    await Signal.create(dataset, { signalTypeId: like.id as string, value: 1 });
    await Signal.create(dataset, { signalTypeId: like.id as string, value: 1 });

    await SignalType.update(dataset, like.id as string, { retired: true });

    // Nothing was removed — which is the entire point.
    expect(await Signal.findAll(dataset)).toHaveLength(2);

    // And the type is still there to be resolved, so a count of what people gave still works.
    // Hiding it from the query instead would read as "nobody ever liked anything".
    const found = await SignalType.findOne(dataset, { where: { slug: 'like' } });
    expect(found?.retired).toBe(true);
  });

  it('comes back whole, because nothing was thrown away', async () => {
    // The scenario a delete cannot serve: withdraw the word, change your mind, and every reaction
    // is exactly where it was. A re-created type would have a new id and none of this history.
    const like = await SignalType.create(dataset, { name: 'Like', slug: 'like' });
    await Signal.create(dataset, { signalTypeId: like.id as string, value: 1 });

    await SignalType.update(dataset, like.id as string, { retired: true });
    await SignalType.update(dataset, like.id as string, { retired: false });

    const restored = await SignalType.findOne(dataset, { where: { slug: 'like' } });
    expect(restored?.retired).toBe(false);
    expect(restored?.id).toBe(like.id);
    expect(await Signal.findAll(dataset, { where: { signalTypeId: like.id as string } })).toHaveLength(1);
  });

  it('starts unretired, so an existing space is unaffected by the field arriving', async () => {
    // `default: false` matters for the pushdown question too: the offered-list filter runs
    // client-side precisely because records predating the field have no value at all here.
    const type = await SignalType.create(dataset, { name: 'Like', slug: 'like' });
    expect(type.retired).toBe(false);
  });
});

describe('an absent property, and what the two backends do with it', () => {
  /*
    Found while adding `SignalType.retired`, and pinned because it decided a design choice.

    A property is a *link* in production, so a record that never had one written has no value at all —
    where this backend holds a row and simply lacks the key. The three cases below are not the same
    across the two, and the middle one was a genuine conformance divergence:

    - `{ field: '' }` does not match an absent value on either. They agree.
    - `{ field: { not: x } }` MATCHED an absent value here, because `undefined !== x` is true in
      JavaScript — and does NOT match in production, because `!=` over an unbound variable excludes the
      row, exactly as SQL's three-valued logic excludes NULL. **A `where` written with `not` is
      therefore green in this suite and silently empty against a real executor**, which is the same
      shape as the `''` contract bug above it.
    - `{ field: { exists: false } }` is the spelling that means "absent" on both.

    This is why `OFFERED_SIGNAL_TYPES` filters client-side instead of pushing
    `{ retired: { not: true } }` down. The `not` form would have passed every test here.

    Since resolved in production's favour (October 2026): the shared query engine now excludes an
    absent value — and `''`, which production never stores — from `not`, so this backend answers what
    a real executor does. The shared conformance suite (`records.not-excludes-absent`) holds both
    backends to it.
  */
  it('writes a declared default, so a record created normally is filterable on it', async () => {
    // The half that works, and why the exposure is narrow: anything built through `create` carries
    // its manifest defaults whether or not the caller passed them, so the property is not absent.
    await SignalType.create(dataset, { name: 'Live', slug: 'live' });
    const gone = await SignalType.create(dataset, { name: 'Gone', slug: 'gone' });
    await SignalType.update(dataset, gone.id as string, { retired: true });

    const offered = await SignalType.findAll(dataset, { where: { retired: false } });
    expect(offered.map((t) => t.name)).toEqual(['Live']);
  });

  it('does not match an absent property against a value', async () => {
    // `avatar` has no declared default, so it is genuinely absent — the stand-in for a field added
    // to an entity after some records already existed.
    await Space.create(dataset, { name: 'Bare' });
    await Space.create(dataset, { name: 'Pictured', avatar: 'inmemory://pic.png' });

    expect(await Space.findAll(dataset, { where: { avatar: '' } })).toHaveLength(0);
  });

  it('does not match an absent property against `not` either, as production does not', async () => {
    // The divergence this block was written to record, closed in production's favour: a `where`
    // written with `not` means the same on both backends now.
    await Space.create(dataset, { name: 'Bare' });
    await Space.create(dataset, { name: 'Pictured', avatar: 'inmemory://pic.png' });
    await Space.create(dataset, { name: 'Other', avatar: 'inmemory://other.png' });

    const matched = await Space.findAll(dataset, { where: { avatar: { not: 'inmemory://pic.png' } } });
    expect(matched.map((s) => s.name)).toEqual(['Other']);
  });

  it('means absent unambiguously with `exists`, on either backend', async () => {
    // The spelling to reach for, and the one the where-grammar documentation now names.
    await Space.create(dataset, { name: 'Bare' });
    await Space.create(dataset, { name: 'Pictured', avatar: 'inmemory://pic.png' });

    const found = await Space.findAll(dataset, {
      where: { OR: [{ avatar: '' }, { avatar: { exists: false } }] },
    });
    expect(found.map((s) => s.name)).toEqual(['Bare']);
  });
});

describe('json properties', () => {
  it('keeps its own copy of a value, so changing one in hand changes nothing until it is saved', async () => {
    const views = ['posts', 'board'];
    const space = await Space.create(dataset, { name: 'Copy', enabledViews: views });
    views.push('calendar');
    (space.enabledViews as string[]).push('map');
    const [read] = await Space.findAll(dataset, { where: { id: space.id } });
    expect(read.enabledViews).toEqual(['posts', 'board']);

    (read.enabledViews as string[]).push('calendar');
    await read.save();
    const [saved] = await Space.findAll(dataset, { where: { id: space.id } });
    expect(saved.enabledViews).toEqual(['posts', 'board', 'calendar']);
  });

  it('takes text as JSON, and refuses text that is not JSON or a value that is text', async () => {
    const space = await Space.create(dataset, { name: 'Text', moduleSettings: '{"call":{"on":true}}' });
    expect(space.moduleSettings).toEqual({ call: { on: true } });
    await expect(Space.create(dataset, { name: 'Bad', enabledViews: 'posts,board' })).rejects.toThrow(/not JSON/);
    await expect(Space.create(dataset, { name: 'Bad', enabledViews: '"posts"' })).rejects.toThrow(/not text/);
  });

  it('reads a stored value that is text and not JSON as absent, reporting it once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const space = await Space.create(dataset, { name: 'Old' });
    (dataset.tables.Space[0] as Record<string, unknown>).archivedWorkflows = 'not json';
    const [read] = await Space.findAll(dataset, { where: { id: space.id } });
    expect(read.archivedWorkflows).toBeUndefined();
    await Space.findAll(dataset, { where: { id: space.id } });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('the links behind a field (`links`)', () => {
  let self = 'did:test:ann';
  const grants = compileEntities(CORE_MANIFEST, { selfId: () => self }).RoleGrant;
  const linksOf = async (id: string) => {
    const [row] = await grants.findAll(dataset, { where: { id }, links: ['revokedAt'] });
    return (row as unknown as { __links: Record<string, { author: string; data: { target: string } }[]> }).__links;
  };

  it('returns one link for every write of the field, oldest first, each with its author and value', async () => {
    self = 'did:test:ann';
    const grant = await grants.create(dataset, { role: 'muted', agent: 'did:test:ben' });
    expect((await linksOf(grant.id)).revokedAt).toEqual([]);
    await grants.update(dataset, grant.id, { revokedAt: '2026-10-10T00:00:00.000Z' });
    self = 'did:test:ben';
    await grants.update(dataset, grant.id, { revokedAt: '2026-10-12T00:00:00.000Z' });
    const links = (await linksOf(grant.id)).revokedAt;
    expect(links.map((l) => [l.author, l.data.target])).toEqual([
      ['did:test:ann', '2026-10-10T00:00:00.000Z'],
      ['did:test:ben', '2026-10-12T00:00:00.000Z'],
    ]);
  });
});
