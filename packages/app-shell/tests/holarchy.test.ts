/**
 * The holarchy, as data: which records are "inside" lines, what may not be put inside what, the
 * layout, and the write into a parent's dataset and its undoing — against the in-memory backend.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { type DatasetProxy, LocationBlock, Space } from '@we/entities';
import { describe, expect, it } from 'vitest';

import {
  followInParents,
  type HeldSpace,
  insideLinks,
  isWithin,
  layoutHolarchy,
  putInside,
  spacesInside,
  spacesInsideOf,
  STAGE,
  takeOutOf,
  whyNotInside,
} from '../src/shared/holarchy';
import { syncSpaceToParent } from '../src/shared/spaceSync';

const held = (id: string, shared = false): HeldSpace => ({
  id,
  ...(shared && { sharedId: `neighbourhood://${id}` }),
  self: { uuid: id, url: shared ? `neighbourhood://${id}` : '' },
});

describe('insideLinks', () => {
  const spaces = [held('coasys', true), held('riverside', true), held('garden')];

  it('reads a record that is not a space’s own, and stands for another held space, as a line', () => {
    const links = insideLinks(spaces, {
      coasys: [{ uuid: 'coasys', url: 'neighbourhood://coasys' }],
      // Riverside holds its own record and one for the garden, which is inside it.
      riverside: [
        { uuid: 'riverside', url: 'neighbourhood://riverside' },
        { uuid: 'garden', url: '' },
      ],
      garden: [{ uuid: 'garden', url: '' }],
    });
    expect(links).toEqual([{ parent: 'riverside', child: 'garden' }]);
  });

  it('lets a space be inside more than one space, and finds a joiner’s record by its address', () => {
    const links = insideLinks(spaces, {
      coasys: [
        { uuid: 'coasys', url: 'neighbourhood://coasys' },
        // The creator's `uuid` is not the joiner's dataset id: the address answers.
        { uuid: 'elsewhere', url: 'neighbourhood://riverside' },
      ],
      riverside: [
        { uuid: 'riverside', url: 'neighbourhood://riverside' },
        { uuid: 'garden', url: '' },
      ],
    });
    expect(links).toEqual([
      { parent: 'coasys', child: 'riverside' },
      { parent: 'riverside', child: 'garden' },
    ]);
    expect(spacesInsideOf(links, 'garden')).toEqual(['riverside']);
    expect(spacesInside(links, 'coasys')).toEqual(['riverside']);
  });

  it('leaves out a record of a space the person does not hold', () => {
    expect(insideLinks(spaces, { riverside: [{ uuid: 'stranger', url: '' }] })).toEqual([]);
  });
});

describe('what may be put inside what', () => {
  const links = [
    { parent: 'a', child: 'b' },
    { parent: 'b', child: 'c' },
  ];
  it('refuses itself, a repeat and a loop, and allows a second parent', () => {
    expect(whyNotInside(links, 'a', 'a')).toMatch(/itself/);
    expect(whyNotInside(links, 'b', 'a')).toMatch(/already/);
    expect(whyNotInside(links, 'a', 'c')).toMatch(/inside this one/);
    expect(whyNotInside(links, 'c', 'a')).toBe('');
    expect(isWithin(links, 'c', 'a')).toBe(true);
    expect(isWithin(links, 'a', 'c')).toBe(false);
  });
});

describe('layoutHolarchy', () => {
  const ids = ['coasys', 'melbourne', 'riverside', 'garden', 'regen', 'october', 'workshop', 'solo'];
  const links = [
    { parent: 'coasys', child: 'riverside' },
    { parent: 'melbourne', child: 'riverside' },
    { parent: 'riverside', child: 'garden' },
    { parent: 'regen', child: 'garden' },
    { parent: 'riverside', child: 'october' },
    { parent: 'october', child: 'workshop' },
  ];

  it('is the same picture for the same spaces, whatever order they come in', () => {
    const a = layoutHolarchy(ids, links);
    const b = layoutHolarchy([...ids].reverse(), links);
    expect(b.nodes).toEqual(a.nodes);
  });

  it('keeps every orb on the stage and apart from the others', () => {
    const { nodes } = layoutHolarchy(ids, links);
    for (const n of nodes) {
      expect(n.x - n.r).toBeGreaterThan(0);
      expect(n.x + n.r).toBeLessThan(STAGE.width);
      expect(n.y - n.r).toBeGreaterThan(0);
      expect(n.y + n.r).toBeLessThan(STAGE.height);
    }
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++)
        expect(Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y)).toBeGreaterThan(
          nodes[i].r + nodes[j].r + 20,
        );
  });

  it('draws a ribbon of three stripes for each line, and none for a line to a space it does not hold', () => {
    const { links: drawn } = layoutHolarchy(ids, [...links, { parent: 'coasys', child: 'gone' }]);
    expect(drawn).toHaveLength(links.length);
    for (const line of drawn) {
      expect(line.paths).toHaveLength(3);
      for (const d of line.paths) expect(d).toMatch(/^M[\d. -]+ C[\d. -]+$/);
    }
  });

  it('places one space, and none, without error', () => {
    expect(layoutHolarchy(['only'], []).nodes).toHaveLength(1);
    expect(layoutHolarchy([], [])).toEqual({ nodes: [], links: [] });
  });
});

describe('putting a space inside another, and taking it out', () => {
  it('writes its record into the parent’s dataset, once, and removes it again', async () => {
    const ports = createInMemoryBackendPorts(
      { selfId: () => 'did:key:z6MkHolarchy' },
      {
        agent: { id: 'did:key:z6MkHolarchy', unlocked: true },
        datasets: [
          { id: 'parent', name: 'Parent' },
          { id: 'child', name: 'Child' },
        ],
      },
    );
    const parent = (await ports.lifecycle.get('parent'))!.handle;
    const child = (await ports.lifecycle.get('child'))!.handle;
    await Space.create(parent, { uuid: 'parent', name: 'Riverside' });
    await Space.create(child, { uuid: 'child', name: 'Garden group', description: 'Beds and seeds' });
    const own = (await Space.findAll(child, {}))[0];

    await putInside(own, parent, ports.schemas);
    // Idempotent: a second press updates the record rather than adding another.
    await putInside(own, parent, ports.schemas);

    const inParent = await Space.findAll(parent, {});
    expect(inParent.map((s) => s.uuid).sort()).toEqual(['child', 'parent']);
    expect(inParent.find((s) => s.uuid === 'child')?.name).toBe('Garden group');
    // The child itself holds nothing of the parent.
    expect((await Space.findAll(child, {})).map((s) => s.uuid)).toEqual(['child']);

    await takeOutOf(own, parent);
    expect((await Space.findAll(parent, {})).map((s) => s.uuid)).toEqual(['parent']);
    expect((await Space.findAll(child, {})).map((s) => s.name)).toEqual(['Garden group']);
  });
});

describe('what a copy inside another space carries', () => {
  async function setup() {
    const ports = createInMemoryBackendPorts(
      { selfId: () => 'did:key:z6MkHolarchy' },
      {
        agent: { id: 'did:key:z6MkHolarchy', unlocked: true },
        datasets: [
          { id: 'parent', name: 'Parent' },
          { id: 'child', name: 'Child' },
        ],
      },
    );
    const parent = (await ports.lifecycle.get('parent'))!.handle;
    const child = (await ports.lifecycle.get('child'))!.handle;
    await Space.create(parent, { uuid: 'parent', name: 'Riverside' });
    await Space.create(child, { uuid: 'child', name: 'Garden group' });
    const own = (await Space.findAll(child, {}))[0];
    await ports.schemas.ensure(child, LocationBlock);
    const place = await LocationBlock.create(child, { latitude: 51.5, longitude: -0.12, city: 'London' });
    await own.setLocation(place);
    const withPlace = (await Space.findAll(child, { include: { location: true } }))[0];
    const dataset = { id: 'parent', name: 'Parent', handle: parent };
    return { ports, parent, own: withPlace, dataset };
  }

  const placesIn = async (parent: DatasetProxy) => (await LocationBlock.findAll(parent, {})).length;

  it('has no place when a space is put inside another, though the space has one', async () => {
    const { ports, parent, own } = await setup();
    expect(own.location?.latitude).toBe(51.5);

    await putInside(own, parent, ports.schemas);

    expect((await Space.findAll(parent, {})).map((s) => s.uuid).sort()).toEqual(['child', 'parent']);
    expect(await placesIn(parent)).toBe(0);
  });

  it('has no place when the copy follows the space, either', async () => {
    const { ports, parent, own, dataset } = await setup();
    await putInside(own, parent, ports.schemas);

    own.name = 'Garden group, renamed';
    await followInParents(own, [dataset], 'child', undefined, ports.schemas);

    expect((await Space.findAll(parent, {})).find((s) => s.uuid === 'child')?.name).toBe('Garden group, renamed');
    expect(await placesIn(parent)).toBe(0);
  });

  it('is not made again by a follow that was reading while the space was taken out', async () => {
    const { ports, parent, own, dataset } = await setup();
    await putInside(own, parent, ports.schemas);

    const follow = followInParents(own, [dataset], 'child', undefined, ports.schemas);
    await takeOutOf(own, parent);
    await follow;

    expect((await Space.findAll(parent, {})).map((s) => s.uuid)).toEqual(['parent']);
  });

  it('is not made by a follow where there was none', async () => {
    const { ports, parent, own } = await setup();
    await syncSpaceToParent(own, parent, ports.schemas, { createIfMissing: false });
    expect((await Space.findAll(parent, {})).map((s) => s.uuid)).toEqual(['parent']);
  });
});
