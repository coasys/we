// @vitest-environment happy-dom
/**
 * The custody service's guardian screens, mapped to the window's own, and drawn in the window.
 * Test DIDs, codes and words only: they open nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CustodyTransport, defaultThreshold, shortDid, withGuardianScreens } from './guardianCustody';
import { heading, isLast, type Screen, type StepInput } from './screens';

const ELI = 'did:test:eli0001';
const BEN = 'did:test:ben0002';
const DEE = 'did:test:dee0003';

const people = [
  { did: ELI, context: 'friend', madeAtMs: 1, eligible: true },
  { did: BEN, context: 'neighbour', madeAtMs: 2, eligible: true },
  { did: DEE, context: 'friend', madeAtMs: 3, eligible: false, daysLeft: 5 },
];

const choose = (error: string | null = null) => ({
  screen: 'choose-guardians',
  did: 'did:test:me',
  people,
  changeDelayS: 0,
  minDelayS: 0,
  maxDelayS: 864000,
  defaultDelayS: 7 * 86400,
  error,
});

/** A custody transport that answers `answers` in order and remembers what it was sent. */
function custody(...answers: unknown[]) {
  const sent: unknown[] = [];
  const queue = [...answers];
  const raw = {
    start: async () => queue.shift(),
    step: async (input: unknown) => {
      sent.push(input);
      return queue.shift();
    },
    cancel: async () => null,
    finish: async () => undefined,
  } as unknown as CustodyTransport;
  return { transport: withGuardianScreens(raw), sent };
}

describe('the custody guardian screens as the window draws them', () => {
  it('lists the people, ticks none, and says when a young credential can be chosen', async () => {
    const { transport } = custody(choose());
    const screen = (await transport.start()) as Extract<Screen, { screen: 'guardians-choose' }>;
    expect(screen.screen).toBe('guardians-choose');
    expect(screen.candidates.map((c) => [c.did, c.chosen, c.eligible])).toEqual([
      [ELI, false, true],
      [BEN, false, true],
      [DEE, false, false],
    ]);
    expect(screen.candidates[2].reason).toBe('They can be a guardian in 5 days.');
    expect(screen.threshold).toBe(2);
    expect(screen.delayDays).toBe(7);
  });

  it('sends the choice as the service takes it, and keeps it when the service refuses it', async () => {
    const { transport, sent } = custody(choose(), choose('Choose at least 2 people.'));
    await transport.start();
    const again = (await transport.step({ kind: 'guardians', dids: [BEN], threshold: 1 })) as Extract<
      Screen,
      { screen: 'guardians-choose' }
    >;
    expect(sent).toEqual([{ kind: 'guardians', guardians: [BEN], threshold: 1 }]);
    expect(again.error).toBe('Choose at least 2 people.');
    expect(again.candidates.map((c) => c.chosen)).toEqual([false, true, false]);
    expect(again.threshold).toBe(1);
  });

  it('draws the queued change with a handover for each guardian, named as they were chosen', async () => {
    const { transport } = custody(choose(), {
      screen: 'guardians-queued',
      id: 'p1',
      dueAtMs: 5,
      guardians: [ELI, BEN],
      threshold: 2,
      delayS: 7 * 86400,
      handovers: [
        { guardian: ELI, code: 'handover-eli' },
        { guardian: BEN, code: 'handover-ben' },
      ],
      card: 'card-1',
    });
    await transport.start();
    const queued = (await transport.step({ kind: 'guardians', dids: [ELI, BEN], threshold: 2 })) as Extract<
      Screen,
      { screen: 'guardians-queued' }
    >;
    expect(queued).toMatchObject({ count: 2, threshold: 2, delayDays: 7, card: 'card-1' });
    expect(queued.handovers?.map((h) => [h.name, h.code])).toEqual([
      [`${shortDid(ELI)} (friend)`, 'handover-eli'],
      [`${shortDid(BEN)} (neighbour)`, 'handover-ben'],
    ]);
    expect(queued.handovers?.every((h) => h.qrSvg.startsWith('<svg'))).toBe(true);
    expect(isLast(queued)).toBe(true);
    expect(heading(queued).lead).toContain('Give each guardian their code in person');
  });

  it('maps the approval: the ask is typed, approving confirms, and the approval code is given back', async () => {
    const { transport, sent } = custody(
      { screen: 'enter-ask', error: null },
      { screen: 'approve-recovery', owner: 'did:test:ana0004', context: 'friend', error: null },
      { screen: 'recovery-approved', owner: 'did:test:ana0004', code: 'approval-1', qrSvg: '<svg/>' },
    );
    expect(await transport.start()).toEqual({ screen: 'enter-ask', error: null });
    const request = await transport.step({ kind: 'ask', code: 'ask-1' });
    expect(request).toEqual({
      screen: 'recovery-request',
      owner: shortDid('did:test:ana0004'),
      code: null,
      context: 'friend',
      error: null,
    });
    const approved = await transport.step({ kind: 'approve' });
    expect(approved).toEqual({
      screen: 'recovery-approved',
      owner: shortDid('did:test:ana0004'),
      approval: { code: 'approval-1', qrSvg: '<svg/>' },
    });
    expect(sent).toEqual([{ kind: 'ask', code: 'ask-1' }, { kind: 'confirm' }]);
    expect(heading(approved as Screen).lead).toContain('Give');
  });

  it('draws a recovery: asks with an approval entry, the delay, and the recovered record', async () => {
    const { transport, sent } = custody(
      { screen: 'enter-identity', error: null },
      {
        screen: 'recovery-asks',
        did: 'did:test:me',
        threshold: 2,
        approved: 1,
        asks: [
          { code: 'ask-a', qrSvg: '<svg/>', approvedBy: ELI },
          { code: 'ask-b', qrSvg: '<svg/>' },
        ],
        error: 'That approval is not for this recovery.',
      },
      { screen: 'recovery-waiting', did: 'did:test:me', id: 'r1', dueAtMs: 90_000 },
      { screen: 'guardian-recovered', did: 'did:test:me', name: 'My laptop', keyId: 'k1', people: 3, guardians: 2 },
    );
    expect((await transport.start()).screen).toBe('enter-identity');
    const waiting = (await transport.step({ kind: 'identity', did: 'did:test:me' })) as Extract<
      Screen,
      { screen: 'recover-waiting' }
    >;
    expect(waiting.needed).toBe(2);
    expect(waiting.entry).toEqual({ error: 'That approval is not for this recovery.' });
    expect(waiting.guardians.map((g) => [g.name, g.approved])).toEqual([
      [shortDid(ELI), true],
      ['Guardian 2', false],
    ]);
    expect(await transport.step({ kind: 'check-recovery' })).toEqual({
      screen: 'recover-delay',
      ends: 90,
      oldDeviceCanCancel: true,
    });
    expect(await transport.step({ kind: 'check-recovery' })).toEqual({
      screen: 'recovered',
      name: 'My laptop',
      restored: { credentials: 3, guardians: 2 },
    });
    expect(sent).toEqual([{ kind: 'identity', did: 'did:test:me' }, { kind: 'check' }, { kind: 'check' }]);
  });

  it('passes the screens the two share, and every other input, through', async () => {
    const words = { screen: 'enter-words', purpose: 'guard', error: null, position: null };
    const { transport, sent } = custody(words, {
      screen: 'pending-cancelled',
      id: 'p1',
      kind: 'guardians',
      state: 'x',
    });
    expect(await transport.start()).toEqual(words);
    const input: StepInput = { kind: 'twelve-words', words: 'amber basket candle' };
    await transport.step(input);
    expect(sent).toEqual([input]);
  });

  it('starts the threshold at 2 where two can be chosen, and lower where fewer can', () => {
    expect([0, 1, 2, 5].map(defaultThreshold)).toEqual([1, 1, 2, 2]);
  });

  it('says the words purposes for the guardians and the cancel', () => {
    const lead = (purpose: 'guard' | 'cancel') =>
      heading({ screen: 'enter-words', purpose, error: null, position: null });
    expect(lead('guard').lead).toContain('signs your new guardians');
    expect(lead('cancel').lead).toContain('cancels the change');
  });
});

describe('the custody guardian screens drawn in the window', () => {
  beforeEach(() => document.body.replaceChildren());

  async function open(...answers: unknown[]) {
    vi.resetModules();
    const { runIdentityWindow } = await import('./window');
    const made = custody(...answers);
    runIdentityWindow(made.transport);
    await vi.waitFor(() => expect(document.querySelector('h1')).not.toBeNull());
    return made.sent;
  }

  const buttons = () => Array.from(document.querySelectorAll('button')).map((b) => b.textContent);
  const click = (label: string) =>
    Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent === label)!
      .click();

  it('shows one QR and a Copy code button for each guardian, and the text only when the copy fails', async () => {
    await open({
      screen: 'guardians-queued',
      id: 'p1',
      dueAtMs: 5,
      guardians: [ELI, BEN],
      threshold: 2,
      delayS: 86400,
      handovers: [
        { guardian: ELI, code: 'handover-eli' },
        { guardian: BEN, code: 'handover-ben' },
      ],
      card: 'card-1',
    });
    expect(document.querySelectorAll('img.qr')).toHaveLength(2);
    expect(buttons().filter((b) => b === 'Copy code')).toHaveLength(2);
    expect(buttons()).toContain('Copy card');
    const texts = Array.from(document.querySelectorAll<HTMLElement>('.link'));
    expect(texts.map((t) => t.hidden)).toEqual([true, true, true]);

    const write = vi.fn(async () => {
      throw new Error('no clipboard');
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    click('Copy code');
    await vi.waitFor(() => expect(texts[0].hidden).toBe(false));
    expect(write).toHaveBeenCalledWith('handover-eli');
    expect(texts[0].textContent).toBe('handover-eli');
    expect(texts[1].hidden).toBe(true);
  });

  it('draws no QR where a code is too long for one, and still copies it', async () => {
    await open({
      screen: 'guardians-queued',
      id: 'p1',
      dueAtMs: 5,
      guardians: [ELI],
      threshold: 1,
      delayS: 86400,
      handovers: [{ guardian: ELI, code: 'x'.repeat(5000) }],
      card: null,
    });
    expect(document.querySelectorAll('img.qr')).toHaveLength(0);
    expect(buttons()).toContain('Copy code');
  });

  it('sends the ask code as typed, and the approval code on the waiting screen', async () => {
    const sent = await open(
      { screen: 'enter-ask', error: null },
      {
        screen: 'recovery-asks',
        did: 'did:test:me',
        threshold: 1,
        approved: 0,
        asks: [{ code: 'ask-a', qrSvg: '<svg/>' }],
        error: null,
      },
    );
    const field = () => document.querySelector<HTMLInputElement>('input[type=text]')!;
    field().value = '  ask-1  ';
    click('Continue');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Waiting for your guardians'));
    expect(sent).toEqual([{ kind: 'ask', code: 'ask-1' }]);
    expect(buttons()).toEqual(['Copy code', 'Add approval', 'Check again', 'Cancel']);
  });

  it('takes a guardian code, and sends it as a share', async () => {
    const sent = await open({ screen: 'enter-share', error: null }, { screen: 'share-kept' });
    document.querySelector<HTMLInputElement>('input[type=text]')!.value = 'handover-1';
    click('Keep code');
    await vi.waitFor(() => expect(document.querySelector('h1')!.textContent).toBe('Code kept'));
    expect(sent).toEqual([{ kind: 'share', code: 'handover-1' }]);
    expect(buttons()).toEqual(['Done']);
  });

  it('shows the approval code to give back, with a QR code', async () => {
    await open({ screen: 'recovery-approved', owner: 'did:test:ana0004', code: 'approval-1', qrSvg: '<svg/>' });
    expect(document.querySelectorAll('img.qr')).toHaveLength(1);
    expect(buttons()).toEqual(['Copy code', 'Done']);
  });
});
