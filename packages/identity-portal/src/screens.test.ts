/**
 * The identity window's wording, and that its bundle and policy stay narrow: the window shows the
 * recovery words, so nothing a template or a post can influence may load or run in it.
 */
import { describe, expect, it, vi } from 'vitest';

// The policy as `vite.js` writes it into the built page.
import policy from '../csp.txt?raw';
import css from './identity.css?raw';
import indexSource from './index.ts?raw';
import {
  blankThen,
  deviceMatchActions,
  deviceMatchNote,
  heading,
  isLast,
  oneAtATime,
  type PageFrames,
  painted,
  refusedField,
  remaining,
  type RevokeTarget,
  type Screen,
  screenTurns,
  sinceMs,
  spreadWords,
  targetLine,
  vouchedLine,
  wordNumber,
} from './screens';
import screensSource from './screens.ts?raw';
import windowSource from './window.ts?raw';

const IDENTITY_CSP = policy.trim();

describe('the identity window', () => {
  it('says what a revocation does, and promises nothing about earlier signatures', () => {
    const confirm = {
      screen: 'revoke-confirm' as const,
      keyId: 'd2',
      name: null,
      rotate: false,
      passphrase: false,
      error: null,
    };
    const lead = heading({ ...confirm, mayHoldMaster: false }).lead;
    expect(lead).toContain("A computer that's offline learns this when it reconnects");
    expect(lead).toContain('may no longer show as yours');
    expect(lead).not.toContain('stays valid');
    expect(lead).not.toContain('master key');
  });

  it('tells before revoking a device the key log let keep the master key that it may still hold a valid one', () => {
    const lead = heading({
      screen: 'revoke-confirm',
      keyId: 'd2',
      name: null,
      mayHoldMaster: true,
      rotate: true,
      passphrase: false,
      error: null,
    }).lead;
    expect(lead).toContain('may still have your master key');
    expect(lead).toContain('Rotate your master key');
    // Not a claim about what the device holds: the log says it may, not that it does.
    expect(lead).not.toMatch(/keeps a copy|stays valid/);
  });

  it('says an unlink keeps what the device did before, and a revoke asks since when', () => {
    const unlink = heading({ screen: 'unlink-confirm', keyId: 'd2', passphrase: false, error: null });
    expect(unlink.title).toBe('Unlink d2?');
    expect(unlink.lead).toContain('what it did before stays yours');
    const revoke = heading({
      screen: 'revoke-confirm',
      keyId: 'd2',
      name: null,
      mayHoldMaster: false,
      rotate: false,
      passphrase: false,
      error: null,
    });
    expect(revoke.title).toBe('Revoke d2?');
    // The record's name stands in for the key id when it has one.
    expect(
      heading({
        screen: 'revoke-confirm',
        keyId: 'd2',
        name: 'Test laptop',
        mayHoldMaster: false,
        rotate: false,
        passphrase: false,
        error: null,
      }).title,
    ).toBe('Revoke Test laptop?');
    expect(revoke.lead).toContain('lost or stolen');
    expect(revoke.lead).toContain('since when');
    expect(heading({ screen: 'unlinked', keyId: 'd2', seq: 2 }).title).toBe('Device unlinked');
    expect(heading({ screen: 'revoked', keyId: 'd2', seq: 3 }).title).toBe('Device revoked');
  });

  it("reads the picked time as the person's local time, and an empty one as now", () => {
    expect(sinceMs('2026-11-21T09:30')).toBe(new Date(2026, 10, 21, 9, 30).getTime());
    expect(sinceMs('')).toBeUndefined();
    // A half-filled picker reports an empty value with `badInput`.
    expect(sinceMs('', true)).toBeNull();
    expect(sinceMs('not a time')).toBeNull();
  });

  it('asks for the two words the custody service chose', () => {
    expect(heading({ screen: 'confirm-words', positions: [3, 11], error: null }).lead).toContain('words 3 and 11');
  });

  it('counts an offer down and numbers the words', () => {
    expect(remaining(1000 + 292, 1000)).toBe('4:52');
    expect(remaining(1000, 2000)).toBe('0:00');
    expect(wordNumber(0)).toBe('01');
    expect(wordNumber(11)).toBe('12');
  });

  it('names the device on the approve card when it gave a hint', () => {
    const match = { screen: 'match' as const, code: 'R7K Q2M', canKeep: false, ownName: false, bot: false };
    expect(heading({ ...match, hint: 'server b' }).title).toBe('Link server b?');
    expect(heading({ ...match, hint: null }).title).toBe('Link this device?');
  });

  it('says a browser is being linked, and that it never holds the master key', () => {
    const match = { screen: 'match' as const, code: 'R7K Q2M', canKeep: false, ownName: false, bot: false, hint: null };
    const shown = heading({ ...match, browser: true });
    expect(shown.title).toBe('Link this browser?');
    expect(shown.lead).toContain('never holds your master key');
  });

  it('asks the holder by key whether to send the master key, and the revoke request names each key from the log', () => {
    const request = {
      screen: 'request' as const,
      id: 'r1',
      keyId: 'd2',
      fingerprint: 'AbCd 1234',
      code: 'R7K Q2M',
      passphrase: false,
      error: null,
    };
    const send = heading({ ...request, kind: 'send-master', device: 'Phone', targets: [] });
    // The key log's key, not the name any device can write, says who asks.
    expect(send.title).toBe('Send master key to d2?');
    expect(send.lead).toContain('Listed as “Phone”');
    expect(send.lead).toContain('same code and key');
    expect(send.lead).toContain('add and remove devices');
    // The code and the log's key and fingerprint are drawn under the heading on both cards.
    expect(windowSource).toContain("el('div', { className: 'code', textContent: screen.code }),");
    expect(windowSource).toContain('textContent: `${screen.keyId} · key ${screen.fingerprint}`');
    expect(windowSource).toMatch(/case 'request': \{[\s\S]*?\.\.\.whoAsks\(screen\)/);

    // A record that renamed the target "Old desktop" and said it keeps no master key: the card
    // still says which key goes, by the log's key id and fingerprint, and that it may hold one.
    const targets: RevokeTarget[] = [
      { keyId: 'd3', fingerprint: 'WxYz 5678', recordName: 'Old desktop', mayHoldMaster: true },
      { keyId: 'd4', fingerprint: 'QrSt 9012', recordName: null, mayHoldMaster: false },
    ];
    const revoke = heading({ ...request, kind: 'confirm-revoke', device: 'Laptop', targets });
    expect(revoke.title).toBe('Remove d3, d4?');
    expect(revoke.title).not.toContain('Old desktop');
    expect(revoke.lead).toContain('Asked by d2, listed as “Laptop”');
    expect(revoke.lead).toContain('same code and key');
    expect(revoke.lead).toContain('d3 may still have your master key');
    expect(revoke.lead).toContain('Rotate your master key');
    expect(revoke.lead).not.toContain('d4 may');
    expect(targetLine(targets[0])).toBe('d3 · key WxYz 5678 · listed as “Old desktop” · may have master key');
    expect(targetLine(targets[1])).toBe('d4 · key QrSt 9012');

    const none = heading({ ...request, kind: 'confirm-revoke', device: 'Laptop', targets: [targets[1]] });
    expect(none.lead).not.toContain('master key');
  });

  it('says on a linked device what it can and cannot do, and what is still on its way', () => {
    const joined = heading({ screen: 'joined', did: 'did:scid:coasys:1:Qm', keyId: 'd2' }).lead;
    expect(joined).toBe("It doesn't have the master key, so it can't add or remove devices.");
    expect(joined).not.toContain('d2');
    expect(heading({ screen: 'revoked', keyId: 'd2', seq: 2 }).title).toBe('Device revoked');
    const note = 'Its name is not saved yet.';
    const linked = heading({ screen: 'linked', seq: 3, masterSent: true, note, bot: false }).lead;
    expect(linked).toContain('entry #3');
    expect(linked).toContain('It gets the master key the next time it unlocks.');
    expect(linked).toContain('Its name is not saved yet.');
    expect(heading({ screen: 'linked', seq: 3, masterSent: false, note: null, bot: false }).lead).toBe(
      "It's entry #3 in your key log.",
    );
  });

  it('says which device joins by what it is: a computer by default, a phone where the phone says so', () => {
    const match = {
      screen: 'device-match',
      code: 'R7K Q2M',
      did: 'did:scid:coasys:1:abc',
      needsAccept: true,
      accepted: true,
      confirmed: false,
    } as const;
    expect(heading(match).lead).toContain('This computer is linked once you confirm there too.');
    expect(heading(match, 'computer').lead).toContain('This computer is linked once you confirm there too.');
    const onPhone = heading(match, 'phone').lead;
    expect(onPhone).toContain('This phone is linked once you confirm there too.');
    expect(onPhone).not.toContain('computer');
    expect(heading({ screen: 'joined', did: 'did:scid:coasys:1:abc', keyId: 'd2' }, 'phone').title).toBe(
      'This phone is linked',
    );
  });

  it('titles the device steps as the Devices page names them', () => {
    expect(heading({ screen: 'enter-code', error: null }).title).toBe('Enter link');
    // The phone joins by the offer a device of the identity shows; the screen is not a last one.
    const join = { screen: 'enter-offer', error: null } as const;
    expect(heading(join).title).toBe('Link this computer');
    expect(heading(join, 'phone').title).toBe('Link this phone');
    expect(heading(join).lead).toContain('Link a host or phone');
    expect(isLast(join)).toBe(false);
    expect(heading({ screen: 'device-code', code: 'coasys:device:1:x', qrSvg: '', expires: 0 }).lead).toContain(
      'choose Enter link',
    );
    const asked = heading({ screen: 'asked', keyId: 'd2', fingerprint: 'AbCd 1234', code: 'R7K Q2M' }).lead;
    expect(asked).toContain('Accept master key');
    // The holder's card shows the same key and code: this one draws them under its heading.
    expect(asked).toContain('Check that it shows this code');
    expect(windowSource).toMatch(/case 'asked':\s+return whoAsks\(screen\);/);
    expect(heading({ screen: 'renamed', keyId: 'd2', name: 'Laptop' }).title).toBe('Renamed to Laptop');
  });

  it('on a first run, asks whether the identity is yours before this computer joins it', () => {
    const card = (needsAccept: boolean, accepted: boolean, confirmed: boolean) =>
      ({
        screen: 'device-match',
        code: 'R7K Q2M',
        did: 'did:scid:coasys:1:Qm',
        needsAccept,
        accepted,
        confirmed,
      }) satisfies Screen;

    // Not a first run: the other device confirms, and nothing is asked here.
    expect(heading(card(false, false, false))).toEqual({
      title: 'Check the code',
      lead: 'If it matches the code on your other device, confirm there.',
    });
    expect(deviceMatchNote(card(false, false, false))).toBe('Waiting for your other device…');

    const ask = heading(card(true, false, false));
    expect(ask.title).toBe('Is this your identity?');
    expect(ask.lead).toBe('If the code matches your other device, confirm on both.');
    expect(deviceMatchNote(card(true, false, false))).toBe('Waiting for both devices…');

    // The other device confirmed first: still asked here, and told what is left.
    const confirmed = heading(card(true, false, true));
    expect(confirmed.title).toBe('Is this your identity?');
    expect(confirmed.lead).toContain('Your other device confirmed.');
    expect(confirmed.lead).toContain('confirm here too');
    expect(deviceMatchNote(card(true, false, true))).toBeNull();

    // Accepted here: it waits for the other device.
    const accepted = heading(card(true, true, false));
    expect(accepted.title).toBe('Confirm on your other device');
    expect(accepted.lead).toBe('This computer is linked once you confirm there too.');
    expect(deviceMatchNote(card(true, true, false))).toBe('Waiting for your other device…');
  });

  it('offers “Confirm” only while the accept is still asked, and waits once', () => {
    const card = (needsAccept: boolean, accepted: boolean, confirmed: boolean) =>
      ({ screen: 'device-match', code: 'R7K Q2M', did: 'did:scid:x', needsAccept, accepted, confirmed }) as const;
    expect(deviceMatchActions(card(false, false, false))).toEqual({ wait: true, accept: false });
    expect(deviceMatchActions(card(true, false, false))).toEqual({ wait: true, accept: true });
    // The other device confirmed (`awaiting-accept`): the button stays.
    expect(deviceMatchActions(card(true, false, true))).toEqual({ wait: true, accept: true });
    // After the accept, the accept is the wait: the window asks for no second one.
    expect(deviceMatchActions(card(true, true, false))).toEqual({ wait: false, accept: false });
    expect(windowSource).toContain("button('Confirm', () => step({ kind: 'accept' }), 'primary')");
  });

  it('sends one cancel for a double click, and answers both clicks with its screen', async () => {
    const joined = { screen: 'joined' as const, did: 'did:scid:x', keyId: 'd2' };
    let sent = 0;
    let answer: (screen: Screen | null) => void = () => {};
    const cancel = oneAtATime(() => {
      sent += 1;
      return new Promise<Screen | null>((resolve) => (answer = resolve));
    });
    const first = cancel();
    const second = cancel();
    expect(sent).toBe(1);
    answer(joined);
    expect(await first).toEqual(joined);
    expect(await second).toEqual(joined);
    // Answered, the next click is a cancel of its own.
    void cancel();
    expect(sent).toBe(2);
    expect(windowSource).toContain('const cancel = oneAtATime(');
  });

  it("draws a wait's answer only while its screen is still shown and nothing was sent since", async () => {
    const matched = {
      screen: 'device-match' as const,
      code: 'R7K Q2M',
      did: 'did:scid:x',
      needsAccept: true,
      accepted: true,
      confirmed: true,
    };
    const joined = { screen: 'joined' as const, did: 'did:scid:x', keyId: 'd2' };
    // The device-match screen waits for the join; the person accepts while it waits.
    for (const order of ['accept first', 'wait first']) {
      const drawn: Screen[] = [];
      const turn = screenTurns();
      turn.mark(); // device-match drawn
      const current = turn.hold(); // its wait-join sent
      turn.mark(); // the accept sent
      const wait = Promise.resolve(matched);
      const accept = Promise.resolve(joined);
      const draw = (screen: Screen) => {
        turn.mark();
        drawn.push(screen);
      };
      const waited = () => wait.then((screen) => current() && draw(screen));
      const accepted = () => accept.then(draw);
      if (order === 'accept first') await accepted().then(waited);
      else await waited().then(accepted);
      expect(drawn, order).toEqual([joined]);
    }
    // A wait whose screen is still shown is drawn.
    const turn = screenTurns();
    turn.mark();
    const current = turn.hold();
    expect(current()).toBe(true);
    // A cancel drops it: its answer may come while the cancel is out, and must not redraw live buttons.
    turn.mark();
    expect(current()).toBe(false);
    expect(windowSource).toMatch(/const cancel = oneAtATime\(\(\) => \{\n  turn\.mark\(\);/);
    expect(windowSource).toMatch(/function waitFor[\s\S]*?const current = turn\.hold\(\);/);
    expect(windowSource).toMatch(/async function run\([\s\S]*?turn\.mark\(\);/);
    expect(windowSource).toMatch(/function draw\(screen: Screen\) \{[\s\S]*?turn\.mark\(\);/);
  });

  it('says what the words do: add and remove devices, restore the identity, rotate the master key', () => {
    const lead = heading({ screen: 'show-words', words: [] }).lead;
    expect(lead).toBe('Write down these 12 words in order. Only you see them, and only now.');
    // No explanation of the master key on the screen that shows the words.
    expect(lead).not.toMatch(/master key|stolen|restore everything/);
  });

  it('titles the words entry by what the words are for', () => {
    const entry = { screen: 'enter-words' as const, error: null, position: null };
    expect(heading({ ...entry, purpose: 'rotate' }).title).toBe('Rotate master key');
    // The new key comes from the same words: a rotation does not help against leaked words.
    expect(heading({ ...entry, purpose: 'rotate' }).lead).toContain('same 12 words');
    expect(heading({ ...entry, purpose: 'rotate' }).lead).toContain('not someone who has your words');
    expect(heading({ ...entry, purpose: 'restore' }).title).toBe('Restore with recovery phrase');
    expect(heading({ ...entry, purpose: 'revoke' }).lead).toContain('also rotates your master key');
    expect(heading({ ...entry, purpose: 'answer' }).lead).toContain('12 words');
    expect(isLast({ ...entry, purpose: 'rotate' })).toBe(false);
  });

  it('spreads a pasted phrase over the word fields from the one it was pasted into', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => `w${i + 1}`).join(' ');
    expect(spreadWords(twelve, 0)).toHaveLength(12);
    expect(spreadWords(`  ${twelve}\n`, 0)[11]).toEqual([11, 'w12']);
    // From field 10 on, only three fields are left.
    expect(spreadWords(twelve, 9)).toEqual([
      [9, 'w1'],
      [10, 'w2'],
      [11, 'w3'],
    ]);
    // One word is an ordinary paste.
    expect(spreadWords('abandon', 4)).toEqual([]);
  });

  it('says what rotating, restoring and removing the master key did', () => {
    const rotated = heading({ screen: 'master-rotated', index: 1, revoked: ['d2'], note: null });
    expect(rotated.title).toBe('Master key rotated');
    expect(rotated.lead).toContain('The old one no longer works on any device.');
    expect(rotated.lead).toContain('Also removed: 1 device.');
    expect(heading({ screen: 'master-rotated', index: 2, revoked: [], note: 'Late.' }).lead).not.toContain('removed');
    const restored = heading({
      screen: 'restored',
      did: 'did:scid:coasys:1:Qm',
      name: 'Laptop',
      keyId: 'd3',
      revoked: ['d1'],
      note: null,
    });
    expect(restored.title).toBe('Identity restored');
    expect(restored.lead).toContain('linked as Laptop');
    expect(restored.lead).toContain('Removed: 1 device.');
    expect(heading({ ...rotated0(), revoked: ['d1', 'd2'] }).lead).toContain('Also removed: 2 devices.');
    // A completion screen names no key id: the person has just chosen, and ids mean nothing to them.
    for (const done of [restored, rotated]) expect(done.lead).not.toMatch(/\bd\d\b/);
    expect(heading({ screen: 'master-removed' }).title).toBe('Master key removed');
    expect(heading({ screen: 'remove-master', error: null }).lead).toContain(
      'your recovery phrase, can still add and remove',
    );
    const devices = heading({
      screen: 'restore-devices',
      did: 'did:scid:coasys:1:Qm',
      devices: [],
      note: "Couldn't read your device list, so devices show without names.",
    }).lead;
    expect(devices).toContain('Select each device you lost');
    expect(devices).toContain("Couldn't read your device list, so devices show without names.");
  });

  it('says the key is rotated even when this computer could not keep it, and offers to try again', () => {
    const notKept: Screen = {
      screen: 'master-not-kept',
      index: 2,
      revoked: ['d2'],
      reason: 'The unlock was cancelled.',
      note: null,
    };
    const { title, lead } = heading(notKept);
    expect(title).toBe('New master key not saved');
    expect(lead).toContain('the old one no longer works');
    expect(lead).toContain('The unlock was cancelled.');
    expect(lead).toContain('Also removed: 1 device.');
    expect(lead).toContain('Enter your recovery phrase again');
    const notLinked: Screen = {
      screen: 'restore-not-linked',
      did: 'did:scid:coasys:1:Qm',
      revoked: ['d1'],
      reason: 'Key storage error: locked.',
    };
    expect(heading(notLinked).title).toBe("This computer isn't linked yet");
    expect(heading(notLinked).lead).toContain('Removed: 1 device.');
    expect(heading(notLinked).lead).toContain('Key storage error: locked.');
    // After a publish, never "Nothing changed".
    for (const screen of [notKept, notLinked]) {
      expect(`${heading(screen).title} ${heading(screen).lead}`).not.toMatch(/nothing (was )?changed/i);
      // Not a last screen: Done would end the step as done, and closing would not cancel the wait.
      expect(isLast(screen), screen.screen).toBe(false);
    }
    // Each offers its try-again, and Close cancels the step that waits for it.
    expect(windowSource).toMatch(
      /case 'master-not-kept':[\s\S]*?step\(\{ kind: 'try-again' \}\)[\s\S]*?button\('Close', cancel\)/,
    );
    expect(windowSource).toMatch(
      /case 'restore-not-linked':[\s\S]*?step\(\{ kind: 'try-again' \}\)[\s\S]*?button\('Close', cancel\)/,
    );
  });

  it('words the make, restore and rotate for the phone they run on, and never for a computer', () => {
    const screens: Screen[] = [
      { screen: 'show-words', words: Array.from({ length: 12 }, () => 'word') },
      { screen: 'name-device', name: 'Phone' },
      { screen: 'enter-words', purpose: 'restore', error: null, position: null },
      { screen: 'enter-words', purpose: 'rotate', error: null, position: null },
      { screen: 'restore-devices', did: 'did:scid:coasys:1:Qm', devices: [], note: null },
      { screen: 'restored', did: 'did:scid:coasys:1:Qm', name: 'Phone', keyId: 'd3', revoked: [], note: null },
      { screen: 'restore-not-linked', did: 'did:scid:coasys:1:Qm', revoked: [], reason: 'Offline.' },
      { screen: 'master-rotated', index: 1, revoked: [], note: null },
      { screen: 'master-not-kept', index: 1, revoked: [], reason: 'Cancelled.', note: null },
      { screen: 'make-stopped', reason: 'The store did not answer.', pending: true },
      { screen: 'make-stopped', reason: 'The store did not answer.', pending: false },
    ];
    for (const screen of screens) {
      const { title, lead } = heading(screen, 'phone');
      expect(`${title} ${lead}`, screen.screen).not.toMatch(/computer/);
      // A string that should be a template: the placeholder would show as it is written.
      expect(`${title} ${lead}`, screen.screen).not.toContain('${');
    }
    const lockOut = screens.find((screen) => screen.screen === 'restore-devices')!;
    expect(heading(lockOut, 'phone').lead).toContain("This phone can't set an earlier time.");
    expect(heading({ screen: 'name-device', name: 'Phone' }, 'phone').title).toBe('Name this phone');
    expect(heading(screens[5], 'phone').lead).toContain('This phone is linked as Phone and has the new master key.');
    expect(heading(screens[6], 'phone').title).toBe("This phone isn't linked yet");
    expect(heading(screens[7], 'phone').lead).toContain('This phone has the new master key.');
  });

  it('says whether a stopped make kept the identity, and offers to try again', () => {
    const pending = heading({ screen: 'make-stopped', reason: 'The store did not answer.', pending: true }, 'phone');
    expect(pending.title).toBe('Identity not published yet');
    expect(pending.lead).toContain('The store did not answer.');
    expect(pending.lead).toContain('Your identity and master key are saved on this phone.');
    expect(pending.lead).toContain("You don't need your recovery phrase.");
    // Opening the app publishes nothing on a phone: only this page can.
    expect(pending.lead).not.toContain('next time it opens');
    expect(pending.lead).toContain('To publish it later, choose Create new identity.');
    const unmade = heading({ screen: 'make-stopped', reason: 'Offline.', pending: false }, 'phone');
    expect(unmade.title).toBe('Identity not created');
    expect(unmade.lead).toContain('Nothing was published.');
    expect(unmade.lead).toContain('Your recovery phrase stays the same.');
    for (const screen of [
      { screen: 'make-stopped', reason: '', pending: true },
      { screen: 'name-device', name: 'Phone' },
    ] as Screen[])
      expect(isLast(screen)).toBe(false);
    // Both wait on the store: their Cancel and Close stay live.
    expect(windowSource).toMatch(
      /case 'make-stopped':[\s\S]*?const close = button\('Close', cancel\);[\s\S]*?step\(\{ kind: 'try-again' \}, \[\], \[close\]\)/,
    );
    expect(windowSource).toMatch(
      /case 'name-device':[\s\S]*?const stop = button\('Cancel', cancel\);[\s\S]*?step\(\{ kind: 'name-device', name: typed\(name\.input\) \}, \[\], \[stop\]\)/,
    );
    expect(windowSource).toContain('if (!live.includes(b)) b.disabled = true;');
  });

  it('draws no answer that comes after a cancel', () => {
    const turn = screenTurns();
    turn.mark(); // the step sent
    const solving = turn.hold();
    expect(solving()).toBe(true);
    // Cancel during the step: its late answer is not the window's any more.
    turn.mark();
    expect(solving()).toBe(false);
    // A step after the cancel (one the cancel stayed for) is drawn.
    turn.mark();
    const next = turn.hold();
    expect(next()).toBe(true);
    expect(solving()).toBe(false);
    // The window holds a turn for each step, wait and "open the page again", checks it before it draws,
    // and a cancel marks.
    expect(windowSource.match(/turn\.hold\(\)/g)).toHaveLength(3);
    expect(windowSource).toContain('if (current()) draw(screen);');
    expect(windowSource).toContain("if (current()) draw({ screen: 'failed', message: String(error) });");
    expect(windowSource).toContain('(screen) => current() && draw(screen)');
    expect(windowSource).toMatch(/const cancel = oneAtATime\(\(\) => \{\n  turn\.mark\(\);/);
  });

  it('blanks the screen, then cancels or finishes at once, saying when the blank screen is drawn', async () => {
    const order: string[] = [];
    let frame: () => void = () => {};
    let drawn: Promise<void> | undefined;
    const left = blankThen(
      () => order.push('blank'),
      () => new Promise<void>((resolve) => (frame = () => (order.push('painted'), resolve()))),
      async (blankDrawn) => {
        order.push('cancel');
        drawn = blankDrawn;
        return null;
      },
    );
    // The host is called before any frame: a cancel stops the work even in the background.
    expect(order).toEqual(['blank', 'cancel']);
    expect(await left).toBeNull();
    frame();
    await drawn;
    expect(order).toEqual(['blank', 'cancel', 'painted']);
    // Cancel and Done both leave through it; the blank screen holds no word.
    expect(windowSource).toContain('const instead = await blankThen(blank, () => painted(page), call);');
    expect(windowSource).toContain('return leave((drawn) => host.cancel(drawn));');
    expect(windowSource).toContain('const finish = () => void leave((drawn) => host.finish(drawn));');
    expect(windowSource).toMatch(/function blank\(\) \{[\s\S]*?forgetWords\(\);\n  root\.replaceChildren\(\);/);
  });

  it('counts the blank screen as shown only once a frame of a page that is not hidden drew it', async () => {
    let hidden = false;
    let frames: (() => void)[] = [];
    let shown: (() => void)[] = [];
    const page: PageFrames = {
      hidden: () => hidden,
      shown: (then) => void shown.push(then),
      frame: (then) => void frames.push(then),
    };
    const run = (queue: (() => void)[]) => queue.splice(0).forEach((f) => f());
    const settled = (p: Promise<void>) => {
      let done = false;
      void p.then(() => (done = true));
      return Promise.resolve().then(() => done);
    };

    // Shown: two frames. No time stands in for them: a slow page is waited for.
    vi.useFakeTimers();
    try {
      const twoFrames = painted(page);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await settled(twoFrames)).toBe(false);
      run(frames);
      expect(await settled(twoFrames)).toBe(false);
      run(frames);
      expect(await settled(twoFrames)).toBe(true);
    } finally {
      vi.useRealTimers();
    }

    // Hidden: nothing passes until the page is shown and two frames draw.
    hidden = true;
    const away = painted(page);
    expect(frames).toEqual([]);
    hidden = false;
    run(shown);
    run(frames);
    expect(await settled(away)).toBe(false);
    run(frames);
    expect(await settled(away)).toBe(true);

    // Hidden before the last frame: it waits to be shown again and starts over.
    const hiddenLater = painted(page);
    run(frames);
    hidden = true;
    run(frames);
    expect(await settled(hiddenLater)).toBe(false);
    hidden = false;
    run(shown);
    run(frames);
    expect(await settled(hiddenLater)).toBe(false);
    run(frames);
    expect(await settled(hiddenLater)).toBe(true);
  });

  it('adds a note to the identity being ready, which a later step left', () => {
    const ready: Screen = {
      screen: 'identity-ready',
      did: 'did:scid:coasys:1:Qm',
      keyId: 'd1',
      vouched: false,
      note: 'Late.',
    };
    expect(heading(ready).lead).toBe('Late.');
    expect(heading({ ...ready, note: null }).lead).toBe('');
    expect(heading(ready).lead).not.toContain('first device');
  });

  it('draws a DID on no screen that makes an identity, and no key log either', () => {
    // Each `textContent: screen.did` in the window, by the case that draws it.
    const cases = [...windowSource.matchAll(/case '([a-z-]+)':(?:(?!case ')[\s\S])*?textContent: screen\.did/g)].map(
      (m) => m[1],
    );
    expect(cases).not.toContain('identity-ready');
    expect(cases.filter((c) => !['device-match', 'pending-refused'].includes(c))).toEqual([]);
    expect(
      heading({ screen: 'identity-ready', did: 'did:scid:coasys:1:Qm', keyId: 'd1', vouched: false }).lead,
    ).not.toMatch(/did:|key log/i);
    for (const restoreScreen of ['restore-devices', 'restore-not-linked', 'restored']) {
      expect(cases).not.toContain(restoreScreen);
    }
  });

  it('says the master key is rotated but the devices are not revoked yet, and retries only the revoke', () => {
    const screen: Screen = {
      screen: 'rotated-not-revoked',
      index: 2,
      keyIds: ['d2'],
      names: [null],
      reason: 'That is before this device was added. Pick a later time.',
      needsWords: true,
    };
    const { title, lead } = heading(screen);
    expect(title).toBe('Device not revoked yet');
    expect(lead).toContain('Your master key was rotated (master #2)');
    expect(lead).toContain('d2 is not revoked yet');
    // A name from the record stands in for the key id; a device without one falls back to it.
    expect(heading({ ...screen, names: ['Test laptop'] }).lead).toContain('but Test laptop is not revoked yet.');
    expect(heading({ ...screen, keyIds: ['d2', 'd3'], names: ['Test laptop', null] }).lead).toContain(
      'but Test laptop, d3 are not revoked yet.',
    );
    expect(heading({ ...screen, keyIds: ['d2', 'd3'], names: [null, null] }).title).toBe('Devices not revoked yet');
    expect(lead).toContain('Pick a later time.');
    expect(lead).toContain('You will enter your recovery phrase');
    expect(heading({ ...screen, keyIds: ['d2', 'd3'], names: [null, null], needsWords: false }).lead).toContain(
      'd2, d3 are not revoked yet',
    );
    expect(heading({ ...screen, needsWords: false }).lead).not.toContain('recovery phrase');
    expect(`${title} ${lead}`).not.toMatch(/nothing (was )?changed/i);
    // The retry lives only in this window: closing it, or a restart, drops it, and the manual way
    // is the Devices list. Never said to resume.
    expect(lead).toContain('Closing this window ends the retry. The device stays unlinked.');
    expect(lead).toContain('To revoke it later, use Devices > Revoke with "Also rotate master key" unticked.');
    for (const sentence of lead.split(/(?<=\.) /)) expect(sentence).toMatch(/\.$/);
    expect(lead).not.toMatch(/executor|\b400\b/);
    expect(lead).not.toMatch(/resume/i);
    // Not a last screen: the rotation stands, and Close cancels the wait.
    expect(isLast(screen)).toBe(false);
    expect(windowSource).toMatch(
      /case 'rotated-not-revoked':[\s\S]*?kind: 'retry-revoke'[\s\S]*?button\('Close', cancel\)/,
    );
  });

  it('keeps the missing-since picker on the revoke with a rotated master key, and on the restore lock-out', () => {
    // The picker is never disabled by the rotate tick, and its time goes with the revoke.
    expect(windowSource).not.toMatch(/since\.disabled/);
    expect(windowSource).toMatch(/kind: 'revoke',\s*rotate: rotate\.checked,[\s\S]*?since: at/);
    expect(windowSource).toMatch(/kind: 'lock-out',[\s\S]*?since: at/);
    expect(heading({ screen: 'restore-devices', did: 'did:scid:coasys:1:Qm', devices: [], note: null }).lead).toContain(
      'since when they were missing',
    );
  });

  it('marks only the refused word field invalid, with a token value, and draws it', () => {
    expect(Array.from({ length: 12 }, (_, i) => refusedField(3, i))).toEqual(
      Array.from({ length: 12 }, (_, i) => i === 2),
    );
    expect(Array.from({ length: 12 }, (_, i) => refusedField(null, i)).some(Boolean)).toBe(false);
    // `aria-invalid` is set to "true" or removed, never toggled empty; focus and style read "true".
    expect(windowSource).not.toMatch(/toggleAttribute\('aria-invalid'/);
    expect(windowSource).toContain("input.setAttribute('aria-invalid', 'true')");
    expect(windowSource).toContain("input.removeAttribute('aria-invalid')");
    expect(windowSource).toContain(`root.querySelector<HTMLInputElement>('input[aria-invalid="true"]')`);
    expect(css).toMatch(
      /input\[aria-invalid='true'\] \{[^}]*border-color: var\(--danger\)[^}]*outline: 2px solid var\(--danger\)/,
    );
  });

  it('fits three word fields to a row however narrow the window', () => {
    expect(css).toMatch(/\.words \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.word input \{[^}]*min-width: 0;[^}]*width: 100%;/);
  });

  it('keeps each field inside its box: padding and border count in its width', () => {
    // A word field at `width: 100%` without it is its padding and border wider than its card, and
    // runs over the next one.
    expect(css).toMatch(/\.word input \{[^}]*box-sizing: border-box;/);
    expect(css).toMatch(
      /input\[type='text'\],\s*input\[type='password'\],\s*input\[type='url'\],\s*input\[type='datetime-local'\] \{[^}]*box-sizing: border-box;/,
    );
  });

  it('draws every kind of field it makes in the theme, never in the browser default', () => {
    const kinds = new Set(
      [...windowSource.matchAll(/type(?:: | = )'([\w-]+)'/g)]
        .map((m) => m[1])
        .filter((kind) => kind !== 'button' && kind !== 'checkbox'),
    );
    expect([...kinds].sort()).toEqual(['datetime-local', 'password', 'text']);
    for (const kind of kinds)
      expect(css).toMatch(new RegExp(`input\\[type='${kind}'\\][,\\s][^{]*\\{[^}]*background: var\\(--sunken\\)`));
  });

  it('puts a word field beside its number, so the twelve fit the 640 px window', () => {
    expect(css).toMatch(/label\.word \{[^}]*flex-direction: row;/);
  });

  it('never draws the 12 words on a screen after the words entry', () => {
    // The window draws only what a screen carries: none of the later screens has a field for words.
    const later: Screen[] = [
      {
        screen: 'enter-words',
        purpose: 'restore',
        error: "Word 3 isn't a recovery phrase word. Check its spelling.",
        position: 3,
      },
      { screen: 'restore-devices', did: 'did:scid:coasys:1:Qm', devices: [], note: null },
      { screen: 'master-rotated', index: 1, revoked: [], note: null },
      { screen: 'restored', did: 'did:scid:coasys:1:Qm', name: 'Laptop', keyId: 'd3', revoked: [], note: null },
      { screen: 'master-removed' },
    ];
    for (const screen of later) expect(Object.keys(screen)).not.toContain('words');
    // The fields are emptied as soon as another screen is drawn.
    expect(windowSource).toMatch(/if \(screen\.screen !== 'enter-words'\) forgetWords\(\);/);
  });

  it('names why a kept identity can never be published, and waits for the person to discard it', () => {
    const refused = {
      screen: 'pending-refused' as const,
      did: 'did:scid:coasys:1:Qm',
      message: 'The identity store holds a different log for did:scid:coasys:1:Qm.',
    };
    expect(heading(refused).lead).toContain('different log');
    expect(heading(refused).lead).toContain("Trying again won't help");
    expect(isLast(refused)).toBe(false);
  });

  it('says a master key that was waiting has now been sent, and ends there', () => {
    const sent = { screen: 'master-sent' as const };
    expect(heading(sent)).toEqual({
      title: 'Master key sent',
      lead: 'Your other device gets it the next time it unlocks.',
    });
    expect(isLast(sent)).toBe(true);
  });

  it('adds a cloud device in four screens, each naming the host and never the master key as leaving the person', () => {
    const host = 'cloud.example.org';
    const address = 'https://cloud.example.org';
    const invite = heading({ screen: 'cloud-invite', host, address, error: null });
    expect(invite.title).toBe('cloud.example.org asks for an invite');
    expect(invite.lead).toContain('invite link, or its code');
    // Every cloud screen shows the address the person opened, not only the name the host gives itself.
    expect(invite.lead).toContain(address);

    const joining = heading({ screen: 'cloud-joining', host, address });
    expect(joining.title).toBe('Join cloud.example.org');
    expect(joining.lead).toContain(address);

    const match = heading({ screen: 'cloud-match', code: 'R7K Q2M', host, address });
    expect(match.lead).toContain(address);
    expect(match.title).toBe('Add cloud.example.org?');
    expect(match.lead).toContain('Your master key stays on your own devices');

    // Activation may be unconfirmed (still pending, failed or ended): the last screen says only that,
    // and where to look.
    expect(heading({ screen: 'cloud-added', host, active: true }).lead).toBe('The host serves you now.');
    const waiting = heading({ screen: 'cloud-added', host, active: false });
    expect(waiting.title).toBe('cloud.example.org added');
    expect(waiting.lead).toContain("couldn't confirm");
    expect(waiting.lead).toContain('Settings > Devices');
    expect(waiting.lead).not.toContain('still setting up');

    // Only the last of the four ends the step: the others wait for the host or for the person.
    expect(isLast({ screen: 'cloud-added', host, active: true })).toBe(true);
    for (const open of [
      { screen: 'cloud-invite' as const, host, address, error: null },
      { screen: 'cloud-joining' as const, host, address },
      { screen: 'cloud-match' as const, code: '', host, address },
    ]) {
      expect(isLast(open), open.screen).toBe(false);
    }
    // Nothing here uses a word the copy rules refuse.
    for (const text of [invite, joining, match, waiting].flatMap((h) => [h.title, h.lead])) {
      expect(text).not.toMatch(/[—;]|please|sorry|server/i);
    }
  });

  it('says whether the new identity has its email checked', () => {
    const ready = { screen: 'identity-ready' as const, did: 'did:scid:coasys:1:Qm', keyId: 'd1' };
    expect(heading({ ...ready, vouched: false }).title).toBe('Identity created');
    expect(vouchedLine(false)).toBe('Email not checked. You can check it later in Settings → Security.');
    expect(vouchedLine(true)).toContain('Email checked');
    const drawn = windowSource.slice(windowSource.indexOf("case 'identity-ready'"));
    expect(drawn.slice(0, drawn.indexOf('case ', 10))).toContain('vouchedLine(screen.vouched)');
  });

  it('checks an email in the browser: the page, the timeout, and the check done', () => {
    const page: Screen = { screen: 'check-email-in-browser', urlOpened: true, note: null, discard: false };
    expect(heading(page).title).toBe('Check your email in the browser');
    expect(heading(page).lead).toBe('Finish the check on the email page in your browser, then come back here.');
    const timedOut: Screen = { screen: 'email-check-timed-out' };
    expect(heading(timedOut).title).toBe('The check timed out');
    const checked: Screen = { screen: 'email-checked', did: 'did:scid:coasys:1:Qm' };
    expect(heading(checked).title).toBe('Your email is checked');
    // The page is asked again as often as it takes; only the check done ends the step.
    expect(isLast(page)).toBe(false);
    expect(isLast(timedOut)).toBe(false);
    expect(isLast(checked)).toBe(true);
    for (const text of [page, timedOut].flatMap((s) => Object.values(heading(s)))) {
      expect(text).not.toMatch(/[—;]|please|sorry|server/i);
    }
  });

  it('has no screens or inputs for typing the address or the code in the window', () => {
    for (const gone of ['enter-email', 'email-code', 'new-code', 'change-email']) {
      expect(windowSource).not.toContain(`'${gone}'`);
    }
  });

  it('waits for the page, opens it again, offers a discard, and ignores the answer a discard ends', () => {
    const at = (name: string) => {
      const from = windowSource.slice(windowSource.indexOf(`case '${name}'`));
      return from.slice(0, from.indexOf('\n    case ', 10));
    };
    const page = at('check-email-in-browser');
    // One wait, held until the page answers.
    expect(page).toContain("waitFor({ kind: 'wait-email-check' })");
    // Opening the page again keeps this screen: it is not a step (a step ends the held wait's turn).
    expect(page).toContain("host.step({ kind: 'open-email-page' })");
    expect(page).toContain("'Open page'");
    expect(page).toContain("'Open again'");
    expect(page).toContain("The browser didn't open.");
    // A discard is a step: it ends the turn, so NoStep, the error that answers the held wait, is not drawn.
    expect(page).toContain("button('Discard this ID', () => step({ kind: 'discard' }), 'danger')");
    expect(page).toContain('screen.discard ?');
    expect(page).toContain('errorLine(screen.note)');
    expect(page).toContain("button('Cancel', cancel)");
    const timedOut = at('email-check-timed-out');
    expect(timedOut).toContain("button('Start again', () => step({ kind: 'open-email-page' }), 'primary')");
    expect(timedOut).toContain("button('Cancel', cancel)");
  });

  it('ends on the screens that end a step', () => {
    expect(isLast({ screen: 'identity-ready', did: 'did:scid:coasys:1:Qm', keyId: 'd1', vouched: false })).toBe(true);
    expect(isLast({ screen: 'revoked', keyId: 'd2', seq: 2 })).toBe(true);
    expect(isLast({ screen: 'unlinked', keyId: 'd2', seq: 2 })).toBe(true);
    expect(isLast({ screen: 'show-words', words: [] })).toBe(false);
    expect(isLast({ screen: 'offer', link: '', qrSvg: '', expires: 0, bot: false })).toBe(false);
    for (const last of [
      { screen: 'joined' as const, did: 'did:scid:coasys:1:Qm', keyId: 'd2' },
      { screen: 'master-taken' as const, did: 'did:scid:coasys:1:Qm', note: null },
      { screen: 'request-answered' as const, kind: 'send-master' as const, device: 'Phone', note: null },
      { screen: 'asked' as const, keyId: 'd2', fingerprint: 'AbCd 1234', code: 'R7K Q2M' },
      { screen: 'renamed' as const, keyId: 'd2', name: 'Laptop' },
      { screen: 'master-rotated' as const, index: 1, revoked: [], note: null },
      {
        screen: 'restored' as const,
        did: 'did:scid:coasys:1:Qm',
        name: 'Laptop',
        keyId: 'd3',
        revoked: [],
        note: null,
      },
      { screen: 'master-removed' as const },
    ]) {
      expect(isLast(last), last.screen).toBe(true);
    }
    // The waits draw a screen and ask for the next; the person ends them only by cancelling.
    for (const waiting of [
      { screen: 'code-sent' as const, expires: 0 },
      { screen: 'device-code' as const, code: '', qrSvg: '', expires: 0 },
      { screen: 'device-match' as const, code: '', did: '', needsAccept: false, accepted: false, confirmed: false },
      { screen: 'device-match' as const, code: '', did: '', needsAccept: true, accepted: true, confirmed: false },
      { screen: 'restore-devices' as const, did: '', devices: [], note: null },
      { screen: 'remove-master' as const, error: null },
    ]) {
      expect(isLast(waiting), waiting.screen).toBe(false);
    }
  });

  it('adds a bot on the screens that link a device, in words about a bot', () => {
    const offer: Screen = { screen: 'offer', link: 'l', qrSvg: '', expires: 0, bot: true };
    expect(heading(offer).title).toBe('Add a bot');
    expect(heading(offer).lead).toContain('give it to your bot');
    const match = { screen: 'match' as const, code: 'R7K Q2M', canKeep: false, ownName: false, bot: true };
    expect(heading({ ...match, hint: 'Notes bot' }).title).toBe('Add Notes bot?');
    expect(heading({ ...match, hint: null }).title).toBe('Add this bot?');
    expect(heading({ screen: 'linked', seq: 4, masterSent: false, note: null, bot: true }).title).toBe('Bot added');
  });

  it("names no app of its own: the host's build hands it the app's name, so each build says its own", () => {
    for (const source of [windowSource, screensSource]) expect(source).not.toMatch(/Coasys/);
    expect(windowSource).toContain("import brand from 'virtual:we-identity-brand'");
  });

  it('runs under the strict policy: no remote content, no inline script, no string sinks', () => {
    expect(IDENTITY_CSP).toContain("default-src 'none'");
    expect(IDENTITY_CSP).toContain("script-src 'self'");
    expect(IDENTITY_CSP).not.toMatch(/unsafe-(inline|eval)|https:/);
    expect(IDENTITY_CSP).toContain("require-trusted-types-for 'script'");
    // The theme's typeface is a file of the window's own, never a `data:` font or a font host.
    expect(IDENTITY_CSP).toMatch(/font-src 'self';/);
  });

  it('imports no code of WE: no template, store or module code reaches the window', () => {
    // Stylesheets and data only: the tokens, and the theme and brand `vite.js` works out at build time.
    const styles = ['@we/tokens/css', 'virtual:we-identity-theme.css', 'virtual:we-identity-brand'];
    for (const source of [indexSource, windowSource, screensSource]) {
      const imports = [...source.matchAll(/(?:from|import) '([^']+)'/g)].map((m) => m[1]);
      for (const name of imports) expect(name.startsWith('./') || styles.includes(name)).toBe(true);
      expect(source).not.toMatch(/\.(innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write\(/);
    }
  });
});

function rotated0(): Extract<Screen, { screen: 'master-rotated' }> {
  return { screen: 'master-rotated', index: 1, revoked: [], note: null };
}
