import { describe, expect, it } from 'vitest';

import { applyStarterRecords, type SpaceStarter, starterMissingFrom } from './spaceStarter';

const reaction = (slug: string, name = slug) => ({ entity: 'SignalType', fields: { slug, name } });
const channel = (title: string, $id?: string) => ({
  entity: 'CollectionBlock',
  in: '$root',
  fields: { kind: 'channel', title },
  ...($id ? { $id } : {}),
});

describe('starterMissingFrom', () => {
  it('leaves out what the space has, by slug, name or title, whatever its case', () => {
    const starter: SpaceStarter = {
      id: 'kit',
      records: [
        reaction('love'),
        reaction('thanks'),
        channel('general'),
        channel('ideas'),
        { entity: 'Topic', fields: { name: 'News' } },
      ],
    };
    const { starter: missing } = starterMissingFrom(starter, [
      { id: 'a', entity: 'SignalType', fields: { slug: 'love', name: 'Adore' } },
      { id: 'b', entity: 'CollectionBlock', fields: { kind: 'channel', title: 'General' } },
      { id: 'c', entity: 'Topic', fields: { name: 'news' } },
      // A post of the same title is not the channel.
      { id: 'd', entity: 'CollectionBlock', fields: { kind: 'post', title: 'ideas' } },
    ]);
    expect(missing.records).toEqual([reaction('thanks'), channel('ideas')]);
  });

  it('never carries settings, rules, landmarks or roles into a space that exists', () => {
    const { starter: missing } = starterMissingFrom(
      {
        id: 'kit',
        policy: 'community',
        settings: { defaultThemeId: 'x' },
        landmarks: { board: '$board' },
        records: [{ entity: 'Role', fields: { slug: 'moderator', name: 'Moderator' } }, channel('board', 'board')],
      },
      [],
    );
    expect(missing).toEqual({ id: 'kit', records: [channel('board', 'board')] });
  });

  it('leaves out a record nothing would recognise again, so a second press adds nothing', () => {
    const post = { entity: 'CollectionBlock', in: '$root', fields: { kind: 'post' } };
    expect(starterMissingFrom({ id: 'kit', records: [post] }, []).starter.records).toEqual([]);
  });

  it('leaves out what is inside a record the space has, and lets new ones refer to it', async () => {
    const starter: SpaceStarter = {
      id: 'kit',
      records: [
        { ...channel('board'), $id: 'board' },
        { ...channel('column'), in: '$board' },
        { entity: 'Topic', fields: { name: 'About the board', home: '$board' } },
      ],
    };
    const { starter: missing, known } = starterMissingFrom(starter, [
      { id: 'there', entity: 'CollectionBlock', fields: { kind: 'channel', title: 'board' } },
    ]);
    expect(missing.records).toHaveLength(1);
    const written: Record<string, unknown>[] = [];
    await applyStarterRecords(
      missing,
      { rootId: 'root', spaceId: 'space', space: { name: '', description: '' }, known },
      {
        create: async (_entity, fields) => (written.push(fields), 'new'),
        landmark: async () => {},
        linkSpace: async () => {},
        compose: async () => {},
      },
    );
    expect(written).toEqual([{ name: 'About the board', home: 'there' }]);
  });

  it('adds roles only when they were asked for, and never who holds one', () => {
    const starter: SpaceStarter = {
      id: 'pack',
      records: [
        { entity: 'Role', $id: 'host', fields: { name: 'Host', slug: 'host' } },
        { entity: 'RoleGrant', fields: { role: '$host', agent: 'someone' } },
      ],
    };
    expect(starterMissingFrom(starter, []).starter.records).toEqual([]);
    const added = starterMissingFrom(starter, [], { roles: true }).starter.records;
    expect(added?.map((r) => r.entity)).toEqual(['Role']);
  });
});
