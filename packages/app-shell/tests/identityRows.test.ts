/** The key log and device list in Settings' words. */
import type { IdentityCustodyView } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import {
  custodyDevice,
  deviceRows,
  keyLogRows,
  lastRotation,
  requestRows,
  servingDevice,
  shortDid,
  shortHash,
} from '../src/shared/identityRows';

const REVOKED_HOLDER = 'Still has your master key. Replace your master key to lock this device out.';
/** Where only the key log speaks: it let the device keep the master key, and the record is gone. */
const REVOKED_MAY_HOLD = 'May still have your master key. Replace your master key to lock this device out.';

describe('keyLogRows', () => {
  const events = [
    { seq: 0, op: 'incept', hash: 'QmZkAAAAAAAAAAAA7rWd', added: [{ id: 'd1', sign: 'z' }], unlinked: [], revoked: [] },
    { seq: 1, op: 'add', hash: 'QmN4BBBBBBBBBByFlk', added: [{ id: 'd2', sign: 'z' }], unlinked: [], revoked: [] },
    { seq: 2, op: 'revoke', hash: null, added: [], unlinked: [], revoked: ['d2'] },
    { seq: 3, op: 'rotate', hash: null, added: [], unlinked: [], revoked: [] },
    { seq: 4, op: 'scope', hash: null, added: [], unlinked: [], revoked: [] },
  ];

  it('words each event, newest first, and marks this computer', () => {
    const rows = keyLogRows(events, 'd1');
    expect(rows.map((r) => [r.position, r.title, r.detail])).toEqual([
      ['#4', 'Scope', ''],
      ['#3', 'Replaced the master key', 'with your recovery phrase'],
      ['#2', 'Locked out d2', 'd2'],
      ['#1', 'Added d2', 'd2'],
      ['#0', 'Created identity', 'with d1 · This computer'],
    ]);
    expect(rows.find((r) => r.seq === 0)!.thisComputer).toBe(true);
    expect(rows.find((r) => r.seq === 1)!.thisComputer).toBe(false);
    expect(rows.find((r) => r.seq === 0)!.hashShort).toBe('QmZk…7rWd');
  });

  it('reads an unlink as the key it retires', () => {
    const [row] = keyLogRows([{ seq: 2, op: 'unlink', hash: null, added: [], unlinked: ['d2'], revoked: [] }], 'd1');
    expect([row.title, row.detail, row.keys, row.icon]).toEqual(['Removed d2', 'd2', ['d2'], 'link-break']);
  });

  it('names this computer and every other key by its id', () => {
    const rows = keyLogRows(events.slice(0, 3), 'd2');
    expect(rows.map((r) => r.title)).toEqual(['Locked out this computer', 'Added this computer', 'Created identity']);
    expect(rows[2].detail).toBe('with d1');
  });
});

describe('deviceRows', () => {
  it('does not offer to remove the only active device, and shows no raw log position', () => {
    const only = deviceRows([
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
    ]);
    expect(only[0].canUnlink).toBe(false);
    expect(only[0].subtitle).not.toContain('#');
    expect(only[0].status).toBe('Active');

    const two = deviceRows([
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      {
        keyId: 'd2',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: false,
        addedSeq: 1,
        unlinkedSeq: null,
        revokedSeq: null,
      },
    ]);
    expect(two.map((r) => r.canUnlink)).toEqual([true, true]);
  });

  it('does not offer to unlink this computer once its key is unlinked or revoked', () => {
    const rows = deviceRows([
      { keyId: 'd1', sign: 'z', author: 'did:key:z', thisDevice: true, addedSeq: 0, unlinkedSeq: 3, revokedSeq: null },
    ]);
    expect(rows.map((r) => [r.status, r.canUnlink, r.canRevoke])).toEqual([['Removed', false, false]]);
  });

  it('puts valid keys first and this computer on top, and offers revoke for the others only, unlink for any active key', () => {
    const rows = deviceRows([
      {
        keyId: 'd3',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: false,
        addedSeq: 3,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      { keyId: 'd2', sign: 'z', author: 'did:key:z', thisDevice: false, addedSeq: 1, unlinkedSeq: null, revokedSeq: 2 },
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
    ]);
    expect(rows.map((r) => [r.keyId, r.label, r.status, r.canUnlink, r.canRevoke])).toEqual([
      ['d1', 'This computer', 'Active', true, false],
      ['d3', 'Unnamed device', 'Active', true, true],
      ['d2', 'Unnamed device', 'Removed', false, false],
    ]);
    // A device row names no key id; the Key log page is where those are read.
    expect(rows[1].subtitle).toBe('');
    expect(rows.map((r) => r.icon)).toEqual(['laptop', 'key', 'key']);
  });

  it('lists a bot key as a device marked as a bot, by the key log alone, to unlink or revoke like any', () => {
    const key = { sign: 'z', author: 'did:key:z', thisDevice: false, unlinkedSeq: null, revokedSeq: null };
    const rows = deviceRows(
      [
        { ...key, keyId: 'd2', addedSeq: 1, bot: true },
        // The record calls this one a bot; the key log does not, so it is not marked.
        { ...key, keyId: 'd3', addedSeq: 2, bot: false },
      ],
      [
        { keyId: 'd2', name: 'Helper', kind: 'desktop-app', holdsMaster: 'no' },
        { keyId: 'd3', name: 'Box', kind: 'bot', holdsMaster: 'no' },
      ],
    );
    expect(rows.map((r) => [r.label, r.bot, r.canUnlink, r.canRevoke])).toEqual([
      ['Helper', true, true, true],
      ['Box', false, true, true],
    ]);
    expect(rows.map((r) => r.icon)).toEqual(['robot', 'key']);
  });

  it('reads a device Active, Unlinked or Revoked, and lets an unlinked one be revoked but not unlinked again', () => {
    const rows = deviceRows([
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      { keyId: 'd2', sign: 'z', author: 'did:key:z', thisDevice: false, addedSeq: 1, unlinkedSeq: 3, revokedSeq: null },
      { keyId: 'd3', sign: 'z', author: 'did:key:z', thisDevice: false, addedSeq: 2, unlinkedSeq: 4, revokedSeq: 5 },
      {
        keyId: 'd4',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: false,
        addedSeq: 6,
        unlinkedSeq: null,
        revokedSeq: null,
      },
    ]);
    expect(rows.map((r) => [r.keyId, r.status, r.unlinked, r.revoked, r.canUnlink, r.canRevoke])).toEqual([
      ['d1', 'Active', false, false, true, false],
      ['d4', 'Active', false, false, true, true],
      ['d2', 'Removed', true, false, false, true],
      ['d3', 'Removed', true, true, false, false],
    ]);
  });

  it('names each device as the private record does, and says which keep the master key', () => {
    const rows = deviceRows(
      [
        {
          keyId: 'd1',
          sign: 'z',
          author: 'did:key:z',
          thisDevice: true,
          addedSeq: 0,
          unlinkedSeq: null,
          revokedSeq: null,
        },
        {
          keyId: 'd2',
          sign: 'z',
          author: 'did:key:z',
          thisDevice: false,
          addedSeq: 1,
          unlinkedSeq: null,
          revokedSeq: null,
        },
        {
          keyId: 'd3',
          sign: 'z',
          author: 'did:key:z',
          thisDevice: false,
          addedSeq: 2,
          unlinkedSeq: null,
          revokedSeq: null,
        },
        {
          keyId: 'd4',
          sign: 'z',
          author: 'did:key:z',
          thisDevice: false,
          addedSeq: 3,
          unlinkedSeq: null,
          revokedSeq: 4,
        },
      ],
      [
        { keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: 'yes' },
        { keyId: 'd2', name: 'Box', kind: 'server', holdsMaster: 'no' },
        { keyId: 'd3', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'offered' },
        // A revoke leaves its copy of the master key valid: the row still says so.
        { keyId: 'd4', name: 'Old', kind: 'desktop-app', holdsMaster: 'yes' },
      ],
    );
    expect(rows.map((r) => [r.label, r.icon, r.master])).toEqual([
      ['Desktop', 'laptop', 'Has master key'],
      ['Box', 'hard-drives', ''],
      ['Laptop', 'laptop', 'Master key sent'],
      ['Old', 'laptop', REVOKED_HOLDER],
    ]);
    expect(rows[0].subtitle).toBe('This computer');
    // Not a master key it keeps: a warning.
    expect(rows[3].holdsMaster).toBe('no');
  });

  it('keeps warning of a device revoked after it was handed the master key', () => {
    const keys = [
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      {
        keyId: 'd2',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: false,
        addedSeq: 1,
        unlinkedSeq: null,
        revokedSeq: null,
      },
    ];
    const handedOver = deviceRows(keys, [
      { keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: 'yes' },
      { keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' },
    ]);
    expect(handedOver[1].master).toBe('Has master key');

    // The revoke: the record's write drops d2's entry, and the key log says d2 may still hold it.
    const revoked = deviceRows(
      [keys[0], { ...keys[1], revokedSeq: 2 }],
      [{ keyId: 'd1', name: 'Desktop', kind: 'desktop-app', holdsMaster: 'yes' }],
      ['d2'],
    );
    expect(revoked.map((r) => [r.label, r.status, r.master])).toEqual([
      ['Desktop', 'Active', 'Has master key'],
      ['Unnamed device', 'Removed', REVOKED_MAY_HOLD],
    ]);

    // A revoked device the log never let keep the master key carries no warning.
    const server = deviceRows([keys[0], { ...keys[1], revokedSeq: 2 }], [], []);
    expect(server[1].master).toBe('');
    expect(server[1].rotateMaster).toBe(false);
    expect(revoked[1].rotateMaster).toBe(true);

    // An unlink does not rotate the master key either: the row warns, in words for a device the
    // person may still have. Before the record's write it still lists the device as a holder.
    const unlinked = [keys[0], { ...keys[1], unlinkedSeq: 2 }];
    const kept = deviceRows(unlinked, [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' }]);
    expect([kept[1].status, kept[1].holdsMaster, kept[1].master, kept[1].rotateMaster]).toEqual([
      'Removed',
      'no',
      "Still has your master key. Replace your master key if you don't have this device any more.",
      true,
    ]);
    expect(deviceRows(unlinked, [], ['d2'])[1].master).toBe(
      "May still have your master key. Replace your master key if you don't have this device any more.",
    );
    expect(deviceRows(unlinked, [], [])[1].master).toBe('');
  });

  it('stops warning once the master key was rotated at or after the revoke', () => {
    const keys = [
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      { keyId: 'd2', sign: 'z', author: 'did:key:z', thisDevice: false, addedSeq: 1, unlinkedSeq: null, revokedSeq: 2 },
    ];
    const stillListed = [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' as const }];
    // A rotation before the revoke left d2 a copy of the new key: the warning stands.
    expect(deviceRows(keys, stillListed, ['d2'], 1)[1]).toMatchObject({ rotateMaster: true });
    // The same event (a revoke that also rotated it), or a later one, shuts the copy out.
    for (const seq of [2, 3]) {
      expect(deviceRows(keys, stillListed, ['d2'], seq)[1]).toMatchObject({ master: '', rotateMaster: false });
    }
    expect(
      lastRotation([
        { seq: 0, op: 'incept' },
        { seq: 3, op: 'rotate' },
        { seq: 4, op: 'add' },
      ]),
    ).toBe(3);
    expect(lastRotation([{ seq: 0, op: 'incept' }])).toBeNull();

    // An unlinked key counts from its unlink, and a revoke after it does not bring the warning back.
    const unlinkedThenRevoked = [keys[0], { ...keys[1], unlinkedSeq: 2, revokedSeq: 4 }];
    expect(deviceRows(unlinkedThenRevoked, stillListed, ['d2'], 3)[1]).toMatchObject({
      master: '',
      rotateMaster: false,
    });
    expect(deviceRows(unlinkedThenRevoked, stillListed, ['d2'], 1)[1]).toMatchObject({ rotateMaster: true });
  });

  it('does not warn for a device the rotation unlinked and the next event revoked', () => {
    // "Revoke and rotate master key": rotate at seq 3 unlinking d2, revoke at seq 4. d2 was never
    // sent the new master key, so the revoke one later does not bring the warning back.
    const keys = [
      {
        keyId: 'd1',
        sign: 'z',
        author: 'did:key:z',
        thisDevice: true,
        addedSeq: 0,
        unlinkedSeq: null,
        revokedSeq: null,
      },
      { keyId: 'd2', sign: 'z', author: 'did:key:z', thisDevice: false, addedSeq: 1, unlinkedSeq: 3, revokedSeq: 4 },
    ];
    const stillListed = [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'yes' as const }];
    expect(deviceRows(keys, stillListed, ['d2'], 3)[1]).toMatchObject({ master: '', rotateMaster: false });
    expect(deviceRows(keys, [], ['d2'], 3)[1]).toMatchObject({ master: '', rotateMaster: false });
    // A revoke after a rotation that did not unlink the key is a device that may hold the new key:
    // it warns.
    const later = [keys[0], { ...keys[1], unlinkedSeq: null, revokedSeq: 4 }];
    expect(deviceRows(later, stillListed, ['d2'], 3)[1]).toMatchObject({ rotateMaster: true });
    expect(deviceRows(later, [], ['d2'], 3)[1]).toMatchObject({ rotateMaster: true });
  });
});

describe('requestRows', () => {
  it('names the device that asked, and each device a revoke would remove', () => {
    const names = [{ keyId: 'd2', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'no' as const }];
    const rows = requestRows(
      [
        { id: 'r1', kind: 'send-master', by: 'd2', keyIds: [], expires: 9 },
        { id: 'r2', kind: 'confirm-revoke', by: 'd2', keyIds: ['d1', 'd3'], expires: 9 },
      ],
      names,
      'd1',
    );
    expect(rows.map((r) => r.title)).toEqual([
      'Laptop asks for the master key',
      'Laptop asks to lock out This computer, d3',
    ]);
    // A removal revokes the device key; a copy of the master key stays valid until it is rotated.
    expect(rows[1].detail).toBe(
      'Their device keys stop working. A device with your master key keeps access until you replace it.',
    );
  });
});

/**
 * Where this device is: on the desktop the custody service runs beside the backend, which marks its
 * own key; on a phone the custody service answers for the phone, which reaches a computer's backend.
 */
describe('this device, on a phone and on a desktop', () => {
  const custody = (thisDevice: IdentityCustodyView['thisDevice']): IdentityCustodyView => ({
    did: 'did:scid:coasys:1:QmIdentity',
    holdsMaster: true,
    unlock: 'os',
    blocked: null,
    devices: [],
    endedHolders: [],
    requests: [],
    masterWaiting: false,
    recordOwed: false,
    thisDevice,
    encMismatch: false,
    anotherCopy: false,
    pending: null,
    unsent: false,
    masterLeft: false,
  });
  // The backend is the laptop's (d1), and marks d1 as its own; the phone is d2.
  const keys = [
    { keyId: 'd1', sign: 'z', author: 'did:key:z', thisDevice: true, addedSeq: 0, unlinkedSeq: null, revokedSeq: null },
    {
      keyId: 'd2',
      sign: 'z',
      author: 'did:key:z',
      thisDevice: false,
      addedSeq: 1,
      unlinkedSeq: null,
      revokedSeq: null,
    },
    {
      keyId: 'd3',
      sign: 'z',
      author: 'did:key:z',
      thisDevice: false,
      addedSeq: 2,
      unlinkedSeq: null,
      revokedSeq: null,
    },
  ];
  const names = [
    { keyId: 'd1', name: 'Laptop', kind: 'desktop-app', holdsMaster: 'no' as const },
    { keyId: 'd3', name: 'Box', kind: 'server', holdsMaster: 'no' as const },
  ];

  it('a desktop names nothing of its own, and the backend’s key stays this computer', () => {
    expect(custodyDevice(custody(null))).toBeNull();
    expect(custodyDevice(custody(undefined))).toBeNull();
    expect(custodyDevice(null)).toBeNull();
    const rows = deviceRows(keys, names, [], null, custodyDevice(custody(null)));
    expect(rows.map((r) => [r.keyId, r.label, r.subtitle, r.icon, r.thisDevice, r.canRevoke])).toEqual([
      ['d1', 'Laptop', 'This computer', 'laptop', true, false],
      ['d2', 'Unnamed device', '', 'key', false, true],
      ['d3', 'Box', '', 'hard-drives', false, true],
    ]);
    // And exactly as before there was a custody device at all.
    expect(rows).toEqual(deviceRows(keys, names, [], null));
  });

  it('a phone is this device, and the computer it reaches is one more device', () => {
    const here = custodyDevice(custody({ keyId: 'd2', kind: 'phone-app', form: 'phone' }));
    expect(here).toEqual({ keyId: 'd2', label: 'This phone', icon: 'device-mobile' });
    const rows = deviceRows(keys, names, [], null, here);
    expect(rows.map((r) => [r.keyId, r.label, r.subtitle, r.icon, r.thisDevice, r.canRevoke])).toEqual([
      ['d2', 'This phone', '', 'device-mobile', true, false],
      // The laptop: its name and kind, and no mark of this device.
      ['d1', 'Laptop', '', 'laptop', false, true],
      ['d3', 'Box', '', 'hard-drives', false, true],
    ]);
    // A name the record gives the phone stays its label, with "This phone" beside it.
    const named = deviceRows(
      keys,
      [...names, { keyId: 'd2', name: 'Pixel', kind: 'phone-app', holdsMaster: 'yes' as const }],
      [],
      null,
      here,
    );
    expect(named[0]).toMatchObject({ keyId: 'd2', label: 'Pixel', subtitle: 'This phone' });
  });

  it('a phone offers Unlink on no row: its identity page cannot unlink a key', () => {
    for (const keyId of ['d2', null]) {
      const here = custodyDevice(custody({ keyId, kind: 'phone-app', form: 'phone' }));
      expect(deviceRows(keys, names, [], null, here).map((r) => r.canUnlink)).toEqual([false, false, false]);
    }
    // A computer still offers it, its own key included.
    expect(deviceRows(keys, names, [], null).map((r) => r.canUnlink)).toEqual([true, true, true]);
  });

  it('a phone the log does not list yet marks no key as this device', () => {
    const here = custodyDevice(custody({ keyId: null, kind: 'phone-app', form: 'phone' }));
    const rows = deviceRows(keys, names, [], null, here);
    expect(rows.every((r) => !r.thisDevice)).toBe(true);
    expect(rows.map((r) => r.label)).toEqual(['Laptop', 'Unnamed device', 'Box']);
  });

  it('the key log and the requests call the phone “This phone”', () => {
    const events = [
      { seq: 0, op: 'incept', hash: null, added: [{ id: 'd1', sign: 'z' }], unlinked: [], revoked: [] },
      { seq: 1, op: 'add', hash: null, added: [{ id: 'd2', sign: 'z' }], unlinked: [], revoked: [] },
    ];
    const phone = keyLogRows(events, 'd2', 'This phone');
    expect(phone.map((r) => [r.title, r.detail, r.thisComputer])).toEqual([
      ['Added this phone', 'd2 · This phone', true],
      ['Created identity', 'with d1', false],
    ]);
    // The desktop's words are unchanged.
    expect(keyLogRows(events, 'd1').map((r) => r.detail)).toEqual(['d2', 'with d1 · This computer']);

    const asks = [{ id: 'r1', kind: 'confirm-revoke' as const, by: 'd3', keyIds: ['d2', 'd1'], expires: 9 }];
    expect(requestRows(asks, names, 'd2', 'This phone')[0].title).toBe('Box asks to lock out This phone, Laptop');
    expect(requestRows(asks, [], 'd1')[0].title).toBe('d3 asks to lock out d2, This computer');
  });

  it('the device serving the session is this computer on a desktop, the host on a phone', () => {
    // The desktop: whatever the record names, the top card is this computer.
    expect(servingDevice(keys, names, custodyDevice(custody(null)))).toEqual({
      label: 'This computer',
      subtitle: 'In use',
      icon: 'desktop',
    });
    expect(servingDevice([], [], null).label).toBe('This computer');

    // A phone: the backend it signs in to marks d1, the laptop, which the record names.
    const here = custodyDevice(custody({ keyId: 'd2', kind: 'phone-app', form: 'phone' }));
    expect(servingDevice(keys, names, here)).toEqual({
      label: 'Laptop',
      subtitle: 'Your host · In use',
      icon: 'laptop',
    });
    // Never "This computer", whether the record names the host or not, or the list is not read yet.
    expect(servingDevice(keys, [], here)).toEqual({
      label: 'Your host',
      subtitle: 'In use',
      icon: 'hard-drives',
    });
    expect(servingDevice([], names, here).label).toBe('Your host');
  });

  it('a computer the person did not name: its record name everywhere, "This computer" only on itself', () => {
    // ad4m's `ad4m-custody` writes an unnamed computer by what it is ("Linux computer"), never as
    // "This computer", which every other device would then show as theirs.
    const unnamed = [{ keyId: 'd1', name: 'Linux computer', kind: 'desktop-app', holdsMaster: 'yes' as const }];
    const desktop = custodyDevice(custody(null));
    expect(servingDevice(keys, unnamed, desktop).label).toBe('This computer');
    expect(deviceRows(keys, unnamed, [], null, desktop)[0]).toMatchObject({
      keyId: 'd1',
      label: 'Linux computer',
      subtitle: 'This computer',
    });
    const phone = custodyDevice(custody({ keyId: 'd2', kind: 'phone-app', form: 'phone' }));
    expect(servingDevice(keys, unnamed, phone)).toEqual({
      label: 'Linux computer',
      subtitle: 'Your host · In use',
      icon: 'laptop',
    });
    const host = deviceRows(keys, unnamed, [], null, phone).find((r) => r.keyId === 'd1');
    expect(host).toMatchObject({ label: 'Linux computer', subtitle: '' });
  });
});

describe('short forms', () => {
  it('keeps short values whole', () => {
    expect(shortHash('Qm123')).toBe('Qm123');
    expect(shortHash(null)).toBe('');
    expect(shortDid('did:scid:coasys:1:QmLongLongLongHash')).toBe('did:scid:coasys:1:QmLo…Hash');
  });
});
