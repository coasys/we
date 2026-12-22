import { describe, expect, it } from 'vitest';

import { PracticeList } from './practice';

const three = () => {
  const list = new PracticeList();
  for (const kind of ['phone', 'laptop', 'server'] as const) void list.add({ act: 'add', kind });
  return list;
};

describe('the practice list', () => {
  it('signs the lines in the order they were made, each with the hash of the one before', async () => {
    const list = three();
    const lines = await list.all();
    expect(lines.map(({ n, act, kind }) => [n, act, kind])).toEqual([
      [1, 'add', 'phone'],
      [2, 'add', 'laptop'],
      [3, 'add', 'server'],
    ]);
    expect(lines[0].before).toBe('');
    expect(new Set(lines.map((line) => line.before)).size).toBe(3);
    for (const line of lines) expect(await list.signedByYou(line)).toBe(true);
  });

  it('refuses a line from another key, and a line that was changed', async () => {
    const list = three();
    const forged = await list.forge({ act: 'add', kind: 'laptop' });
    expect(forged.n).toBe(4);
    expect(await list.signedByYou(forged)).toBe(false);
    expect(await list.all()).toHaveLength(3);
    const [first] = await list.all();
    expect(await list.signedByYou({ ...first, kind: 'server' })).toBe(false);
  });

  it('saves a file that says it is no identity, and holds no DID and no private key', async () => {
    const text = await three().file();
    const file = JSON.parse(text);
    expect(file.practice).toBe(true);
    expect(file.note).toContain('not an identity');
    expect(Object.keys(file.key)).toEqual(['crv', 'x', 'y']);
    expect(file.lines).toHaveLength(3);
    expect(text).not.toContain('did:');
  });
});
