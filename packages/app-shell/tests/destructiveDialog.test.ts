/**
 * What the host says when a template asks to delete something.
 *
 * Written in the host's own words rather than the template's, because the template is the thing
 * being guarded against. What is worth testing is that the words are *true of the request* — a
 * dialog that said "this record" about seven of them would be the guard misreporting the very thing
 * somebody is about to answer.
 */
import { describe, expect, it } from 'vitest';

import { describeDestructive } from '../src/shared/destructiveWording';

describe('deleting a set of records', () => {
  const ask = (records: unknown) => describeDestructive('ops.core.deleteRecords', [{ records }]);

  it('counts what is in the list', () => {
    /*
      The number is the whole reason this case exists. Somebody answering "delete these?" over a
      rubber-band selection cannot count what is inside a dashed rectangle on a dense canvas, and
      the difference between three and thirty is the difference between yes and no.
    */
    const many = ask([
      { id: 'a', entity: 'TaskBlock' },
      { id: 'b', entity: 'TaskBlock' },
      { id: 'c', entity: 'TaskBlock' },
    ]);

    expect(many.title).toBe('Delete 3 TaskBlocks?');
    expect(many.body).toContain('everyone in this space');
  });

  it('names the kind where the set agrees on one', () => {
    // A sweep usually catches one kind of thing, and naming it says what is about to be lost where
    // a bare count says only how much.
    expect(ask([{ id: 'a', entity: 'EventBlock' }]).title).toBe('Delete this EventBlock?');
  });

  it('falls back to "records" for a mixed selection', () => {
    const mixed = ask([
      { id: 'a', entity: 'TaskBlock' },
      { id: 'b', entity: 'EventBlock' },
    ]);

    expect(mixed.title).toBe('Delete 2 records?');
  });

  it('says something rather than nothing for a request it cannot read', () => {
    // The direction to fail in: a destructive action whose arguments surprise this still gets a
    // dialog, rather than a confident sentence about a count of zero.
    expect(ask(undefined).title).toBe('Delete 0 records?');
    expect(ask([{ id: 'a' }]).title).toBe('Delete this record?');
  });
});

describe('removing an app', () => {
  it('says what goes and, as plainly, what stays', () => {
    const { title, body } = describeDestructive('weApp.bundles.removeBundle', ['field-guide']);
    expect(title).toBe('Remove this app?');
    expect(body).toMatch(/go from your library/);
    expect(body).toMatch(/kinds of record it added.*stay/);
  });
});

describe('leaving a host', () => {
  it('says it is the whole account, and whether the data stays', () => {
    const kept = describeDestructive('weApp.host.leave', [true, false]);
    expect(kept.body).toMatch(/whole account/);
    expect(kept.body).toMatch(/data stays/);
    const deleted = describeDestructive('weApp.host.leave', [false, false]);
    expect(deleted.title).toBe('Leave this host and delete your data?');
    expect(deleted.body).toMatch(/no one can recover it/);
  });
});

describe('the people and invites of a host', () => {
  it('says removing a person deletes the data they kept, and what revoking an invite stops', () => {
    const removed = describeDestructive('weApp.host.removePerson', ['t9']);
    expect(removed.title).toBe('Remove this person?');
    expect(removed.body).toMatch(/deletes the data they kept/);
    const revoked = describeDestructive('weApp.host.revokeInvite', ['i1']);
    expect(revoked.title).toBe('Revoke this invite?');
    expect(revoked.body).toMatch(/No one can join with it/);
  });
});

describe('deleting a shape', () => {
  it('says the records made with it stay', () => {
    const { title, body } = describeDestructive('shell.deleteRecordType', ['shape-1']);
    expect(title).toBe('Delete this shape?');
    expect(body).toMatch(/Records already created keep their data/);
  });
});
