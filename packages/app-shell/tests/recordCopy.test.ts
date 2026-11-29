/**
 * A held record copied with a write laid over it. The in-memory backend's rows hold every field as
 * their own, so they cannot show this; AD4M's model answers `id` from a getter on its prototype, with
 * no setter, and the copy used to be made by assignment, which threw on `id`.
 */
import type { Space } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { withOwnFields } from '../src/shared/recordCopy';
import { withFields } from '../src/shared/spaceSync';
import { withRow } from '../src/shared/stores/space/context';

/** A row shaped like AD4M's model: `id` a prototype getter over a field of the instance's own. */
class GetterRow {
  _baseExpression: string;
  title: string;
  constructor(id: string, title: string) {
    this._baseExpression = id;
    this.title = title;
  }
  get id(): string {
    return this._baseExpression;
  }
}

describe('copying a held record', () => {
  it('lays a write over a row whose id is a prototype getter', () => {
    const rows = [new GetterRow('urn:a', 'old'), new GetterRow('urn:b', 'other')];
    const next = withRow(rows, { id: 'urn:a', title: 'new' });
    expect(next[0]).not.toBe(rows[0]);
    expect(next[0]).toBeInstanceOf(GetterRow);
    expect(next[0]!.id).toBe('urn:a');
    expect(next[0]!.title).toBe('new');
    expect(next[1]).toBe(rows[1]);
    // The held row is untouched.
    expect(rows[0]!.title).toBe('old');
  });

  it('writes fields over a space whose id is a prototype getter', () => {
    const space = new GetterRow('urn:space', 'Garden') as unknown as Space;
    const copy = withFields(space, { id: 'urn:space', name: 'Allotment' } as Partial<Space>);
    expect(copy).toBeInstanceOf(GetterRow);
    expect(copy.id).toBe('urn:space');
    expect((copy as unknown as { name: string }).name).toBe('Allotment');
    expect((copy as unknown as GetterRow).title).toBe('Garden');
  });

  it('never calls an inherited setter', () => {
    let calls = 0;
    class Tracked {
      own = 1;
      set value(_v: number) {
        calls++;
      }
    }
    const copy = withOwnFields(new Tracked() as Tracked & { value?: number }, { value: 2 });
    expect(calls).toBe(0);
    expect(copy.value).toBe(2);
    expect(copy.own).toBe(1);
  });
});
