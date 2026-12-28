// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Screen, StepInput } from './screens';

const confirm = (error: string | null = null, rotate = false): Screen => ({
  screen: 'revoke-confirm',
  keyId: 'd2',
  name: null,
  mayHoldMaster: false,
  rotate,
  passphrase: true,
  error,
});

async function openOn(answers: Screen[], first: Screen = confirm()) {
  vi.resetModules();
  const { runIdentityWindow } = await import('./window');
  const sent: StepInput[] = [];
  runIdentityWindow({
    start: () => Promise.resolve(first),
    step: (input) => {
      sent.push(input);
      return Promise.resolve(answers.shift() ?? { screen: 'failed', message: 'no more answers' });
    },
    cancel: () => Promise.resolve(null),
    finish: () => Promise.resolve(),
  });
  await vi.waitFor(() => expect(document.querySelector('input[type=datetime-local]')).not.toBeNull());
  return sent;
}

const picker = () => document.querySelector<HTMLInputElement>('input[type=datetime-local]')!;
const passphrase = () => document.querySelector<HTMLInputElement>('input[type=password]')!;
const revoke = () =>
  Array.from(document.querySelectorAll('button'))
    .find((b) => b.textContent === 'Lock out')!
    .click();

describe('the revoke confirm screen', () => {
  beforeEach(() => document.body.replaceChildren());

  it('keeps the picked time across a wrong passphrase, so the retry sends the same time', async () => {
    const sent = await openOn([confirm('Wrong passphrase.'), { screen: 'revoked', keyId: 'd2', seq: 3 }]);
    picker().value = '2026-11-20T08:00';
    passphrase().value = 'wrong';
    revoke();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Wrong passphrase.'));

    expect(picker().value).toBe('2026-11-20T08:00');
    passphrase().value = 'right';
    revoke();
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    const at = new Date(2026, 10, 20, 8, 0).getTime();
    expect(sent).toEqual([
      { kind: 'revoke', rotate: false, passphrase: 'wrong', since: at },
      { kind: 'revoke', rotate: false, passphrase: 'right', since: at },
    ]);
  });

  it('sends nothing for a half-filled time, and says why', async () => {
    const sent = await openOn([]);
    Object.defineProperty(picker(), 'validity', { value: { badInput: true } });
    passphrase().value = 'right';
    revoke();

    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('Enter the whole date and time');
  });

  it('keeps "Also replace master key" and the passphrase as set across a half-filled time', async () => {
    const sent = await openOn([{ screen: 'failed', message: 'stop here' }]);
    const rotate = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    rotate.checked = true;
    passphrase().value = 'right';
    Object.defineProperty(picker(), 'validity', { value: { badInput: true }, configurable: true });
    revoke();

    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('Enter the whole date and time');
    expect(document.querySelector<HTMLInputElement>('input[type=checkbox]')).toBe(rotate);
    expect(rotate.checked).toBe(true);
    expect(passphrase().value).toBe('right');
  });

  it('sends no time for an empty picker: the store takes its own', async () => {
    const sent = await openOn([{ screen: 'revoked', keyId: 'd2', seq: 3 }]);
    passphrase().value = 'right';
    revoke();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({ kind: 'revoke', rotate: false, passphrase: 'right' });
  });

  it('sends the picked time with "Also replace master key": the revoke after the rotation carries it', async () => {
    const sent = await openOn([{ screen: 'failed', message: 'stop here' }]);
    picker().value = '2026-11-20T08:00';
    const rotate = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    rotate.checked = true;
    rotate.dispatchEvent(new Event('change'));

    expect(picker().disabled).toBe(false);
    passphrase().value = 'right';
    revoke();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({
      kind: 'revoke',
      rotate: true,
      passphrase: 'right',
      since: new Date(2026, 10, 20, 8, 0).getTime(),
    });
  });

  it('says "leave empty to use now" only on a picker that starts empty', async () => {
    await openOn([]);
    expect(picker().closest('label')?.textContent).toBe('Missing since (leave empty to use now)');
  });

  it('after the rotation without its revoke, retries only the revoke, with a time the person may correct', async () => {
    const sent = await openOn([
      {
        screen: 'rotated-not-revoked',
        index: 1,
        keyIds: ['d2'],
        names: [null],
        reason: 'That is before this device was added. Pick a later time.',
        needsWords: true,
      },
      { screen: 'master-rotated', index: 1, revoked: ['d2'], note: null },
    ]);
    picker().value = '2026-11-20T08:00';
    passphrase().value = 'right';
    revoke();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Device not locked out yet'));
    expect(document.body.textContent).toContain('Pick a later time.');
    // The field starts filled, so it is a time to correct, not one to leave empty.
    expect(picker().closest('label')?.textContent).toBe('Missing since');
    // The time sent is still there to correct.
    expect(picker().value).toBe('2026-11-20T08:00');
    picker().value = '2026-11-20T09:00';
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Lock out now')!
      .click();
    await vi.waitFor(() => expect(sent).toHaveLength(2));

    expect(sent[1]).toEqual({ kind: 'retry-revoke', since: new Date(2026, 10, 20, 9, 0).getTime() });
  });

  it('asks since when the lost devices were missing on a restore, and sends it with the lock-out', async () => {
    const sent = await openOn([{ screen: 'failed', message: 'stop here' }], {
      screen: 'restore-devices',
      did: 'did:scid:coasys:1:Qm',
      devices: [{ keyId: 'd2', name: 'Phone', kind: 'app', lockOut: true }],
      note: null,
    });
    picker().value = '2026-11-20T08:00';
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Restore')!
      .click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toMatchObject({
      kind: 'lock-out',
      keyIds: ['d2'],
      since: new Date(2026, 10, 20, 8, 0).getTime(),
    });
  });

  it('keeps the ticks and the name across a half-filled time, so a device still held is never locked out', async () => {
    const sent = await openOn([{ screen: 'failed', message: 'stop here' }], {
      screen: 'restore-devices',
      did: 'did:scid:coasys:1:Qm',
      devices: [
        { keyId: 'd2', name: 'Phone', kind: 'app', lockOut: true },
        { keyId: 'd3', name: 'Laptop', kind: 'app', lockOut: true },
      ],
      note: null,
    });
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    // The laptop is still in hand: it stays.
    boxes[1].checked = false;
    document.querySelector<HTMLInputElement>('input[placeholder="Home desktop"]')!.value = 'Desk';
    Object.defineProperty(picker(), 'validity', { value: { badInput: true }, configurable: true });
    const restore = () =>
      Array.from(document.querySelectorAll('button'))
        .find((b) => b.textContent === 'Restore')!
        .click();
    restore();

    expect(sent).toEqual([]);
    expect(document.body.textContent).toContain('Enter the whole date and time');
    // The form stands as it was: the same boxes, with the ticks the person left.
    expect(Array.from(document.querySelectorAll('input[type=checkbox]'))).toEqual(boxes);
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);

    Object.defineProperty(picker(), 'validity', { value: { badInput: false }, configurable: true });
    picker().value = '2026-11-20T08:00';
    restore();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({
      kind: 'lock-out',
      keyIds: ['d2'],
      name: 'Desk',
      since: new Date(2026, 10, 20, 8, 0).getTime(),
    });
  });
});

describe('the time a revoke is retried from', () => {
  beforeEach(() => document.body.replaceChildren());

  const restoreThen = (keyIds: string[]) =>
    openOn(
      [
        {
          screen: 'rotated-not-revoked',
          index: 1,
          keyIds,
          names: keyIds.map(() => null),
          reason: 'The device list could not be written.',
          needsWords: false,
        },
        { screen: 'failed', message: 'stop here' },
      ],
      {
        screen: 'restore-devices',
        did: 'did:scid:coasys:1:Qm',
        devices: [
          { keyId: 'd2', name: 'Phone', kind: 'app', lockOut: true },
          { keyId: 'd3', name: 'Laptop', kind: 'app', lockOut: true },
        ],
        note: null,
      },
    );
  const press = (label: string) =>
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === label)!
      .click();

  it("after a restore, starts from the restore's time for the devices it locked out", async () => {
    const sent = await restoreThen(['d3', 'd2']);
    picker().value = '2026-11-20T08:00';
    press('Restore');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Devices not locked out yet'));

    expect(picker().value).toBe('2026-11-20T08:00');
    press('Lock out now');
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ kind: 'retry-revoke', since: new Date(2026, 10, 20, 8, 0).getTime() });
  });

  it('starts empty for devices the time was not picked for', async () => {
    await restoreThen(['d4']);
    picker().value = '2026-11-20T08:00';
    press('Restore');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Device not locked out yet'));

    expect(picker().value).toBe('');
  });
});

describe('"Also replace master key"', () => {
  beforeEach(() => document.body.replaceChildren());

  const note = () =>
    Array.from(document.querySelectorAll<HTMLElement>('p.note')).find((p) =>
      p.textContent?.includes('recovery phrase next'),
    )!;

  it('says the recovery phrase comes next only while it is ticked', async () => {
    await openOn([]);
    const rotate = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(rotate.checked).toBe(false);
    expect(note().hidden).toBe(true);

    rotate.checked = true;
    rotate.dispatchEvent(new Event('change'));
    expect(note().hidden).toBe(false);

    rotate.checked = false;
    rotate.dispatchEvent(new Event('change'));
    expect(note().hidden).toBe(true);
  });

  it('says it from the start on a screen sent with it ticked', async () => {
    await openOn([], confirm(null, true));
    expect(note().hidden).toBe(false);
  });
});

describe('the enter-code screen', () => {
  beforeEach(() => document.body.replaceChildren());

  it('asks for the link in plain words, not the link format', async () => {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    runIdentityWindow({
      start: () => Promise.resolve({ screen: 'enter-code', error: null }),
      step: () => Promise.resolve({ screen: 'failed', message: 'unused' }),
      cancel: () => Promise.resolve(null),
      finish: () => Promise.resolve(),
    });
    await vi.waitFor(() => expect(document.querySelector('input[type=text]')).not.toBeNull());
    const placeholder = document.querySelector<HTMLInputElement>('input[type=text]')!.placeholder;
    expect(placeholder).toBe('Paste the link from the new device');
    expect(placeholder).not.toContain('coasys');
  });
});

describe('the enter-offer screen', () => {
  beforeEach(() => document.body.replaceChildren());

  const open = async (first: Screen) => {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    const sent: StepInput[] = [];
    runIdentityWindow({
      start: () => Promise.resolve(first),
      step: (input) => {
        sent.push(input);
        return Promise.resolve({ screen: 'failed', message: 'unused' });
      },
      cancel: () => Promise.resolve(null),
      finish: () => Promise.resolve(),
    });
    await vi.waitFor(() => expect(document.querySelector('input[type=text]')).not.toBeNull());
    return sent;
  };

  it('asks for the link alone, with no host address', async () => {
    await open({ screen: 'enter-offer', error: null });
    expect(document.querySelectorAll('input[type=text], input[type=url]')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('Host address');
    expect(document.querySelector<HTMLInputElement>('input[type=text]')!.value).toBe('');
  });

  it('shows the link the person gave again, with the error, and sends it on Continue', async () => {
    const sent = await open({ screen: 'enter-offer', error: 'that offer has expired', link: 'coasys:offer:1:x' });
    expect(document.querySelector<HTMLInputElement>('input[type=text]')!.value).toBe('coasys:offer:1:x');
    expect(document.body.textContent).toContain('that offer has expired');
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Continue')!
      .click();
    expect(sent).toEqual([{ kind: 'offer', link: 'coasys:offer:1:x' }]);
  });
});

/** The text of the elements `input` names in `attribute`. */
const describedBy = (input: HTMLInputElement, attribute = 'aria-describedby') =>
  document.getElementById(input.getAttribute(attribute) ?? '')?.textContent;

describe('a time not finished, to assistive technology', () => {
  beforeEach(() => document.body.replaceChildren());

  const screens: Array<[string, Screen, string]> = [
    ['a revoke', confirm(), 'Lock out'],
    [
      'a restore',
      {
        screen: 'restore-devices',
        did: 'did:scid:coasys:1:Qm',
        devices: [{ keyId: 'd2', name: 'Phone', kind: 'app', lockOut: true }],
        note: null,
      },
      'Restore',
    ],
    [
      'a revoke retried',
      { screen: 'rotated-not-revoked', index: 1, keyIds: ['d2'], names: [null], reason: 'Again.', needsWords: false },
      'Lock out now',
    ],
  ];

  it.each(screens)('on %s marks the picker invalid, describes it and focuses it', async (_, first, press) => {
    await openOn([], first);
    const button = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === press)!;
    expect(picker().hasAttribute('aria-invalid')).toBe(false);
    expect(picker().hasAttribute('aria-describedby')).toBe(false);

    Object.defineProperty(picker(), 'validity', { value: { badInput: true }, configurable: true });
    button.focus();
    button.click();
    expect(picker().getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(picker())).toContain('Enter the whole date and time');
    expect(document.activeElement).toBe(picker());

    // Still half-filled: it stays marked.
    picker().dispatchEvent(new Event('input'));
    expect(picker().getAttribute('aria-invalid')).toBe('true');

    // Cleared: an empty picker is a time to send.
    Object.defineProperty(picker(), 'validity', { value: { badInput: false }, configurable: true });
    picker().dispatchEvent(new Event('input'));
    expect(picker().hasAttribute('aria-invalid')).toBe(false);
    expect(picker().hasAttribute('aria-describedby')).toBe(false);
    expect(document.body.textContent).not.toContain('Enter the whole date and time');
  });
});

describe('a refused word, to assistive technology', () => {
  beforeEach(() => document.body.replaceChildren());

  it('is described by the reason until the refusal clears', async () => {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    const words = (position: number | null, error: string | null): Screen => ({
      screen: 'enter-words',
      purpose: 'restore',
      position,
      error,
    });
    const answers: Screen[] = [words(null, 'These words are not your identity.')];
    runIdentityWindow({
      start: () => Promise.resolve(words(3, 'Word 3 is not in the list.')),
      step: () => Promise.resolve(answers.shift()!),
      cancel: () => Promise.resolve(null),
      finish: () => Promise.resolve(),
    });
    const field = (n: number) => document.querySelector<HTMLInputElement>(`input[aria-label="Word ${n}"]`)!;
    await vi.waitFor(() => expect(field(3)).not.toBeNull());

    expect(describedBy(field(3))).toBe('Word 3 is not in the list.');
    expect(describedBy(field(3), 'aria-errormessage')).toBe('Word 3 is not in the list.');
    expect(field(2).hasAttribute('aria-describedby')).toBe(false);

    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Continue')!
      .click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('not your identity'));
    expect(field(3).hasAttribute('aria-describedby')).toBe(false);
    expect(field(3).hasAttribute('aria-errormessage')).toBe(false);
    expect(field(3).hasAttribute('aria-invalid')).toBe(false);
  });
});

// The phone's custody dates every revocation "now": a picker there would take a time and drop it, and
// a revocation cannot be redone.
describe('on a phone, which cannot date a revocation', () => {
  beforeEach(() => document.body.replaceChildren());

  async function onPhone(first: Screen, answers: Screen[] = []) {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    const sent: StepInput[] = [];
    runIdentityWindow({
      deviceNoun: 'phone',
      start: () => Promise.resolve(first),
      step: (input) => {
        sent.push(input);
        return Promise.resolve(answers.shift() ?? { screen: 'failed', message: 'no more answers' });
      },
      cancel: () => Promise.resolve(null),
      finish: () => Promise.resolve(),
    });
    await vi.waitFor(() => expect(document.querySelector('button')).not.toBeNull());
    return sent;
  }
  const press = (label: string) =>
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === label)!
      .click();
  const noTimeAsked = () => {
    expect(document.querySelector('input[type=datetime-local]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/missing since|from the time above|from then on/i);
  };

  it('revokes with no time, and still says what the custody service refused', async () => {
    const sent = await onPhone(confirm('Wrong passphrase.', true));
    noTimeAsked();
    expect(document.body.textContent).toContain('Wrong passphrase.');
    passphrase().value = 'right';
    press('Lock out');

    expect(sent).toEqual([{ kind: 'revoke', rotate: true, passphrase: 'right' }]);
  });

  it('locks lost devices out with no time', async () => {
    const sent = await onPhone({
      screen: 'restore-devices',
      did: 'did:scid:coasys:1:Qm',
      devices: [{ keyId: 'd2', name: 'Phone', kind: 'app', lockOut: true }],
      note: null,
    });
    noTimeAsked();
    press('Restore');

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'lock-out', keyIds: ['d2'] });
    expect(sent[0]).not.toHaveProperty('since');
  });

  it('retries a revoke with no time', async () => {
    const sent = await onPhone({
      screen: 'rotated-not-revoked',
      index: 1,
      keyIds: ['d2'],
      names: [null],
      reason: "The identity store didn't answer.",
      needsWords: true,
    });
    noTimeAsked();
    press('Lock out now');

    expect(sent).toEqual([{ kind: 'retry-revoke' }]);
  });
});

/** Opens the window on `first`, answering each step with the next of `answers`. */
async function openScreen(first: Screen, answers: Screen[] = []) {
  vi.resetModules();
  const { runIdentityWindow } = await import('./window');
  const sent: StepInput[] = [];
  runIdentityWindow({
    start: () => Promise.resolve(first),
    step: (input) => {
      sent.push(input);
      return Promise.resolve(answers.shift() ?? { screen: 'failed', message: 'no more answers' });
    },
    cancel: () => Promise.resolve(null),
    finish: () => Promise.resolve(),
  });
  await vi.waitFor(() => expect(document.body.textContent).not.toBe(''));
  return sent;
}

describe('the passphrase screen', () => {
  beforeEach(() => document.body.replaceChildren());

  it('keeps the first field and empties the second when the two did not match', async () => {
    const sent = await openScreen({ screen: 'set-passphrase', error: null }, [
      { screen: 'set-passphrase', error: 'The two passphrases do not match.' },
    ]);
    const [first, second] = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=password]'));
    first!.value = 'a long enough passphrase';
    second!.value = 'a different passphrase';
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === 'Continue')!
      .click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('do not match'));

    const [again, confirmation] = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=password]'));
    expect(again!.value).toBe('a long enough passphrase');
    expect(confirmation!.value).toBe('');
    expect(sent).toEqual([
      { kind: 'passphrase', passphrase: 'a long enough passphrase', confirm: 'a different passphrase' },
    ]);
  });

  it('starts empty on a first draw', async () => {
    await openScreen({ screen: 'set-passphrase', error: null });
    const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=password]'));
    expect(fields.map((f) => f.value)).toEqual(['', '']);
  });
});

describe('the identity created screen', () => {
  beforeEach(() => document.body.replaceChildren());

  it('shows no DID and no key log', async () => {
    await openScreen({
      screen: 'identity-ready',
      did: 'did:scid:coasys:1:QmSecretLooking',
      keyId: 'd1',
      vouched: false,
    });
    expect(document.body.textContent).toContain('Identity created');
    expect(document.body.textContent).not.toContain('first device');
    expect(document.body.textContent).not.toMatch(/did:|key log/i);
  });

  it('leads with nothing, and leaves by a button that says what comes next', async () => {
    await openScreen({ screen: 'identity-ready', did: 'did:scid:coasys:1:Qm', keyId: 'd1', vouched: false });
    expect(document.querySelector('h1 + p')).toBeNull();
    const buttons = Array.from(document.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Get started']);
    expect(buttons[0]!.classList.contains('start')).toBe(true);
  });

  it('names the app the build was made for on that button', async () => {
    vi.doMock('virtual:we-identity-brand', () => ({ default: { name: 'Coasys', mark: null } }));
    try {
      await openScreen({ screen: 'identity-ready', did: 'did:scid:coasys:1:Qm', keyId: 'd1', vouched: false });
      expect(Array.from(document.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Start using Coasys']);
    } finally {
      vi.doUnmock('virtual:we-identity-brand');
    }
  });

  it('leads with the note a later step left, when there is one', async () => {
    await openScreen({
      screen: 'identity-ready',
      did: 'did:scid:coasys:1:Qm',
      keyId: 'd1',
      vouched: false,
      note: 'Your devices were not saved.',
    });
    expect(document.querySelector('h1 + p')?.textContent).toBe('Your devices were not saved.');
  });

  it('is drawn in the middle of the window, as every closing screen is, and a step before it is not', async () => {
    await openScreen({ screen: 'identity-ready', did: 'did:scid:coasys:1:Qm', keyId: 'd1', vouched: false });
    expect(document.querySelector('main')!.classList.contains('end')).toBe(true);
    await openScreen({ screen: 'linked', seq: 2, masterSent: false, note: null, bot: false });
    expect(document.querySelector('main')!.classList.contains('end')).toBe(true);
    await openScreen({ screen: 'name-device', name: '' });
    expect(document.querySelector('main')!.classList.contains('end')).toBe(false);
    const css = readFileSync(resolve(import.meta.dirname, 'identity.css'), 'utf8');
    expect(css).toMatch(/main\.end\s*\{[^}]*justify-content: center;[^}]*align-items: center;[^}]*text-align: center/);
  });

  it('gives the swirl to that button alone, and holds it still under reduced motion', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'identity.css'), 'utf8');
    expect(css).toMatch(/button\.start[^{]*\{[^}]*animation: start-swirl/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*button\.start[^{]*\{\s*animation: none/);
  });
});

describe('a link to hand over', () => {
  beforeEach(() => document.body.replaceChildren());

  const offer = (bot: boolean): Screen => ({
    screen: 'offer',
    link: 'coasys:offer:1:' + 'x'.repeat(300),
    qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    expires: Date.now() / 1000 + 300,
    bot,
  });

  it('shows the status first, the link only behind "Copy link", and a QR for a phone', async () => {
    await openScreen(offer(false));
    const body = document.body;
    const visible = Array.from(body.querySelectorAll<HTMLElement>('.link')).filter((n) => !n.hidden);
    expect(visible).toEqual([]);
    expect(body.querySelector('img.qr')).not.toBeNull();
    const status = body.querySelector('p.note')!;
    const copy = Array.from(body.querySelectorAll('button')).find((b) => b.textContent === 'Copy link')!;
    expect(status.textContent).toContain('Waiting for your device');
    // The status comes before the QR and the buttons, so it is above the fold.
    expect(
      status.compareDocumentPosition(body.querySelector('img.qr')!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(status.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.textContent).not.toContain('ad4m-executor');
  });

  it('draws no QR for a bot, which takes the link by copy', async () => {
    await openScreen(offer(true));
    expect(document.body.querySelector('img.qr')).toBeNull();
    expect(document.body.textContent).toContain('Waiting for the bot');
  });

  const copyWith = async (clipboard: Partial<Clipboard> | undefined) => {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    await openScreen(offer(true));
    // Taken before the click: the test's step answers the claim wait at once, which replaces the screen.
    const copy = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Copy link')!;
    const link = document.querySelector<HTMLElement>('.link')!;
    const problem = Array.from(document.querySelectorAll<HTMLElement>('p.error')).find((p) =>
      p.textContent?.includes("Couldn't copy"),
    )!;
    copy.click();
    // The click handler awaits the clipboard: let its promise settle.
    await new Promise((r) => setTimeout(r, 0));
    return { copy, link, problem };
  };

  it('says "Copied" only after the clipboard takes the link', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const { copy, link, problem } = await copyWith({ writeText });
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^coasys:offer:1:/));
    expect(copy.textContent).toBe('Copied');
    expect(link.hidden).toBe(true);
    expect(problem.hidden).toBe(true);
  });

  it('shows the link to copy by hand when the clipboard refuses the write', async () => {
    const { copy, link, problem } = await copyWith({ writeText: () => Promise.reject(new Error('denied')) });
    expect(copy.textContent).toBe('Copy link');
    expect(problem.hidden).toBe(false);
    expect(link.hidden).toBe(false);
    expect(link.textContent).toMatch(/^coasys:offer:1:/);
  });

  it('shows the link to copy by hand when there is no clipboard', async () => {
    const { copy, link, problem } = await copyWith(undefined);
    expect(copy.textContent).toBe('Copy link');
    expect(problem.hidden).toBe(false);
    expect(link.hidden).toBe(false);
  });
});

describe('the email check in the browser', () => {
  type Pending = { input: StepInput; resolve: (s: Screen) => void; reject: (e: unknown) => void };
  const inBrowser = (urlOpened = true, discard = false): Screen => ({
    screen: 'check-email-in-browser',
    urlOpened,
    note: null,
    discard,
  });
  const failed = (message: string): Screen => ({ screen: 'failed', message });

  async function open(first: Screen, cancelAnswer: Screen | null = null) {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    const pending: Pending[] = [];
    runIdentityWindow({
      start: () => Promise.resolve(first),
      step: (input) =>
        new Promise<Screen>((resolve, reject) => {
          pending.push({ input, resolve, reject });
        }),
      cancel: () => Promise.resolve(cancelAnswer),
      finish: () => Promise.resolve(),
    });
    await vi.waitFor(() => expect(document.querySelector('button')).not.toBeNull());
    return pending;
  }
  const kinds = (pending: Pending[]) => pending.map((p) => p.input.kind);
  const click = (label: string) =>
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === label)!
      .click();
  const has = (label: string) => Array.from(document.querySelectorAll('button')).some((b) => b.textContent === label);
  const text = () => document.body.textContent ?? '';

  beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
  });

  it('sends one wait and shows the screen it answers', async () => {
    const pending = await open(inBrowser());
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    pending[0]!.resolve({ screen: 'email-checked', did: 'did:key:z6Mk' });
    await vi.waitFor(() => expect(text()).toContain('Email checked'));
    expect(kinds(pending)).toEqual(['wait-email-check']);
  });

  it('opens the page again without a second wait, keeps the screen, and still shows the wait answer', async () => {
    const pending = await open(inBrowser());
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    click('Open again');
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check', 'open-email-page']));
    pending[1]!.resolve(inBrowser(false));
    await vi.waitFor(() => expect(has('Open page')).toBe(true));
    expect(has('Cancel')).toBe(true);
    expect(kinds(pending)).toEqual(['wait-email-check', 'open-email-page']);
    // The held wait was not dropped by the reopen.
    pending[0]!.resolve({ screen: 'email-checked', did: 'did:key:z6Mk' });
    await vi.waitFor(() => expect(text()).toContain('Email checked'));
  });

  it('sends one reopen at a time, so a second click cannot draw an old failure over the wait', async () => {
    const pending = await open(inBrowser());
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    click('Open again');
    click('Open again');
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check', 'open-email-page']));
    await new Promise((r) => setTimeout(r, 20));
    expect(kinds(pending)).toEqual(['wait-email-check', 'open-email-page']);
    pending[1]!.resolve(inBrowser());
    await vi.waitFor(() => expect(has('Open again')).toBe(true));
    click('Open again');
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check', 'open-email-page', 'open-email-page']));
    pending[2]!.resolve(inBrowser());
    pending[0]!.resolve({ screen: 'email-checked', did: 'did:key:z6Mk' });
    await vi.waitFor(() => expect(text()).toContain('Email checked'));
  });

  it('shows the wait answer even when the reopen is answered after it', async () => {
    const pending = await open(inBrowser(false));
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    click('Open page');
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending[0]!.resolve({ screen: 'email-check-timed-out' });
    await vi.waitFor(() => expect(has('Start again')).toBe(true));
    // The reopen's late answer must not bring the old screen back.
    pending[1]!.resolve(inBrowser());
    await new Promise((r) => setTimeout(r, 20));
    expect(has('Start again')).toBe(true);
    expect(has('Open again')).toBe(false);
  });

  it.each([
    ['resolves', (p: Pending) => p.resolve({ screen: 'email-checked', did: 'did:key:late' })],
    ['rejects', (p: Pending) => p.reject(new Error('NoStep'))],
  ])('ignores the held wait when it %s after Cancel', async (_name, settle) => {
    const pending = await open(inBrowser(), failed('cancel refused'));
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    click('Cancel');
    await vi.waitFor(() => expect(text()).toContain('cancel refused'));
    settle(pending[0]!);
    await new Promise((r) => setTimeout(r, 20));
    expect(text()).toContain('cancel refused');
    expect(text()).not.toContain('did:key:late');
    expect(text()).not.toContain('NoStep');
  });

  it.each([
    ['resolves', (p: Pending) => p.resolve({ screen: 'email-checked', did: 'did:key:late' })],
    ['rejects', (p: Pending) => p.reject(new Error('NoStep'))],
  ])('ignores the held wait when it %s after Discard this ID', async (_name, settle) => {
    const pending = await open(inBrowser(true, true));
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check']));
    click('Discard this ID');
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['wait-email-check', 'discard']));
    pending[1]!.resolve(failed('discarded here'));
    await vi.waitFor(() => expect(text()).toContain('discarded here'));
    settle(pending[0]!);
    await new Promise((r) => setTimeout(r, 20));
    expect(text()).toContain('discarded here');
    expect(text()).not.toContain('did:key:late');
    expect(text()).not.toContain('NoStep');
  });

  it('offers Discard this ID only when the screen says so', async () => {
    await open(inBrowser(true, false));
    expect(has('Discard this ID')).toBe(false);
  });

  it('says when the browser did not open, and shows why the check starts again', async () => {
    await open({ screen: 'check-email-in-browser', urlOpened: false, note: 'The link expired.', discard: false });
    expect(text()).toContain("The browser didn't open.");
    expect(text()).toContain('The link expired.');
    expect(has('Open page')).toBe(true);
    expect(has('Open again')).toBe(false);
  });

  it('starts again from the timed-out screen and shows the answer', async () => {
    const pending = await open({ screen: 'email-check-timed-out' });
    expect(has('Cancel')).toBe(true);
    click('Start again');
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['open-email-page']));
    pending[0]!.resolve(inBrowser());
    await vi.waitFor(() => expect(has('Open again')).toBe(true));
    await vi.waitFor(() => expect(kinds(pending)).toEqual(['open-email-page', 'wait-email-check']));
  });
});
