// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createNotConnectedGuardianTransport, guardianScreens, TEST_WORDS } from './guardianTransport.notConnected';
import { delayLeft, heading, isLast, type Screen, type StepInput } from './screens';

const NOW = 1_800_000_000;

describe('the guardian screens: words', () => {
  const all = guardianScreens(NOW);

  it('says what a guardian choice does and how long it takes', () => {
    const { title, lead } = heading(all.choose);
    expect(title).toBe('Choose your guardians');
    expect(lead).toContain('2 of them can approve');
    expect(lead).toContain('7 days');
  });

  it('tells the guardian who asks, and to check the code', () => {
    const { title, lead } = heading(all.request);
    expect(title).toBe('Approve recovery for Dana?');
    expect(lead).toContain('same code');
  });

  it('says on the waiting screen that the old device can cancel', () => {
    expect(heading(all['recover-delay']).lead).toContain('can cancel');
    expect(heading({ screen: 'recover-delay', ends: NOW, oldDeviceCanCancel: false }).lead).not.toContain('cancel');
  });

  it('counts the approvals', () => {
    expect(heading(all['recover-waiting']).lead).toBe('1 of 2 approved. Ask the others to open the app and approve.');
  });

  it('names who ended a cancelled recovery', () => {
    expect(heading(all.cancelled).lead).toContain('A device you still hold');
    expect(heading({ screen: 'recover-cancelled', by: 'you' }).lead).toContain('You cancelled');
  });

  it('ends on the screens that finish a flow, and on no other', () => {
    for (const name of ['queued', 'approved', 'recovered', 'cancelled']) expect(isLast(all[name])).toBe(true);
    for (const name of ['choose', 'request', 'recover-start', 'recover-waiting', 'recover-delay']) {
      expect(isLast(all[name])).toBe(false);
    }
  });

  it('words the waiting time', () => {
    expect(delayLeft(NOW + 6 * 86400 + 23 * 3600, NOW)).toBe('6 days 23 hours');
    expect(delayLeft(NOW + 86400, NOW)).toBe('1 day');
    expect(delayLeft(NOW + 3600, NOW)).toBe('1 hour');
    expect(delayLeft(NOW + 60, NOW)).toBe('under an hour');
    expect(delayLeft(NOW - 5, NOW)).toBe('under an hour');
  });
});

describe('the guardian screens: the fixed-data transport', () => {
  it('refuses a choice with fewer than two people, then queues a good one', async () => {
    const transport = createNotConnectedGuardianTransport('choose', () => NOW);
    const refused = await transport.step({ kind: 'guardians', dids: ['did:test:ana'], threshold: 1 });
    expect(refused).toMatchObject({ screen: 'guardians-choose', error: expect.stringContaining('at least 2') });
    const queued = await transport.step({
      kind: 'guardians',
      dids: ['did:test:ana', 'did:test:ben', 'did:test:cy'],
      threshold: 2,
    });
    expect(queued).toEqual({ screen: 'guardians-queued', count: 3, threshold: 2, delayDays: 7 });
  });

  it('walks a recovery: ask, wait for approvals, wait for the delay, new words, recovered', async () => {
    const transport = createNotConnectedGuardianTransport('recover', () => NOW);
    expect((await transport.start()).screen).toBe('recover-start');
    expect((await transport.step({ kind: 'start-recovery' })).screen).toBe('recover-waiting');
    expect((await transport.step({ kind: 'check-recovery' })).screen).toBe('recover-delay');
    const words = await transport.step({ kind: 'check-recovery' });
    expect(words).toEqual({ screen: 'show-words', words: TEST_WORDS });
    expect((await transport.step({ kind: 'words-written' })).screen).toBe('recovered');
  });

  it('says so for a step that is not a guardian step', async () => {
    const transport = createNotConnectedGuardianTransport('approve', () => NOW);
    expect((await transport.step({ kind: 'remove' })).screen).toBe('failed');
  });
});

async function open(flow: 'choose' | 'approve' | 'recover') {
  vi.resetModules();
  const { runIdentityWindow } = await import('./window');
  const sent: StepInput[] = [];
  const inner = createNotConnectedGuardianTransport(flow);
  runIdentityWindow({
    ...inner,
    step: (input) => {
      sent.push(input);
      return inner.step(input);
    },
  });
  await vi.waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
  return sent;
}

const click = (label: string) =>
  Array.from(document.querySelectorAll('button'))
    .find((b) => b.textContent === label)!
    .click();

describe('the guardian screens: drawn in the window', () => {
  beforeEach(() => document.body.replaceChildren());

  it('sends the ticked people and the number, and draws the queued screen', async () => {
    const sent = await open('choose');
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    expect(boxes).toHaveLength(4);
    boxes[0].checked = true;
    boxes[1].checked = true;
    boxes[2].checked = true;
    document.querySelector<HTMLInputElement>('input[type=text]')!.value = '2';
    click('Choose');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Guardians change queued'));
    expect(sent).toEqual([{ kind: 'guardians', dids: ['did:test:ana', 'did:test:ben', 'did:test:cy'], threshold: 2 }]);
    expect(Array.from(document.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Done']);
  });

  it('disables a person whose credential is too young and says why', async () => {
    await open('choose');
    const boxes = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    expect(boxes.map((b) => b.disabled)).toEqual([false, false, false, true]);
    expect(document.body.textContent).toContain(
      "Dee can't be a guardian yet. You met 2 days ago. They can be a guardian in 5 days.",
    );
  });

  it('shows one ask for each guardian who has not approved, as a code and a QR code', async () => {
    const qr = (text: string) => `<svg xmlns="http://www.w3.org/2000/svg"><title>${text}</title></svg>`;
    const screen = guardianScreens(NOW, qr)['recover-waiting'] as Extract<Screen, { screen: 'recover-waiting' }>;
    expect(screen.guardians.map((g) => g.ask?.code ?? null)).toEqual([
      null,
      'we-recover:1:test-nonce-4821:test-share-key-0001:ben',
      'we-recover:1:test-nonce-4821:test-share-key-0001:cy',
    ]);
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    runIdentityWindow({
      start: async () => screen,
      step: async () => screen,
      cancel: async () => null,
      finish: async () => {},
    });
    await vi.waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
    expect(document.querySelectorAll('li img.qr')).toHaveLength(2);
    // The code text stays hidden: a Copy code button carries it.
    const copies = [...document.querySelectorAll('li button')].filter((b) => b.textContent === 'Copy code');
    expect(copies).toHaveLength(2);
    expect([...document.querySelectorAll<HTMLElement>('li .link')].every((t) => t.hidden)).toBe(true);
  });

  it('refuses a person whose credential is too young, even when sent', async () => {
    const transport = createNotConnectedGuardianTransport('choose', () => NOW);
    const refused = await transport.step({
      kind: 'guardians',
      dids: ['did:test:ana', 'did:test:ben', 'did:test:dee'],
      threshold: 2,
    });
    expect(refused).toMatchObject({
      screen: 'guardians-choose',
      error: expect.stringContaining("Dee can't be a guardian yet"),
    });
  });

  it('says what the record holds again after a recovery', () => {
    expect(heading(guardianScreens(NOW).recovered).lead).toContain('It holds 3 people you know and 3 guardians');
  });

  it('shows the code a guardian checks, and approves', async () => {
    const sent = await open('approve');
    expect(document.querySelector('.code')!.textContent).toBe('482 913');
    click('Approve');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Approved'));
    expect(sent).toEqual([{ kind: 'approve' }]);
  });

  it('shows the new words only in the window, and never sends them back', async () => {
    const sent = await open('recover');
    click('Ask guardians');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Waiting for your guardians'));
    expect(document.querySelectorAll('li')).toHaveLength(3);
    click('Check again');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Waiting time'));
    expect(document.body.textContent).toContain('can cancel');
    click('Check again');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Save your recovery phrase'));
    expect(document.querySelectorAll('.word')).toHaveLength(12);
    expect(JSON.stringify(sent)).not.toContain(TEST_WORDS[0]);
  });

  it('draws every guardian screen with a title and no failure', async () => {
    const screens: Screen[] = Object.values(guardianScreens(NOW));
    for (const screen of screens) {
      document.body.replaceChildren();
      vi.resetModules();
      const { runIdentityWindow } = await import('./window');
      runIdentityWindow({
        start: async () => screen,
        step: async () => screen,
        cancel: async () => null,
        finish: async () => {},
      });
      await vi.waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
      expect(document.querySelector('h1')!.textContent).not.toBe('Something went wrong');
    }
  });
});
