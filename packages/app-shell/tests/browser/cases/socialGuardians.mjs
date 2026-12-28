/**
 * Guardians in Settings, under Coasys Glow: none yet, set, a change that waits with its cancel, and a
 * request to approve. The guardians and the request are NOT CONNECTED to the identity client: they are
 * the fixed test data of `guardianFlows.notConnected.ts`. A change that waits is real in the app, read from
 * `identity.status`; here it is fixed data too. `WE_BROWSER_SHOTS` photographs each state.
 */
export const name = 'Guardians: empty, set, a pending change, a request to approve';
export const scenario = 'social:guardians';
export const widths = [1280];

const STATES = [
  ['empty', ['No guardians yet', 'Choose guardians']],
  ['set', ['Guardian 1', '2 of 3 guardians must agree.', 'Change guardians', 'Recover my identity']],
  [
    'pending',
    ['Waiting to take effect', 'New guardians', 'Takes effect on 31 December 2026 unless you cancel it.', 'Cancel'],
  ],
  ['request', ['Asked of you', 'test-nonce-4821']],
];

const text = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
    out.push(root.textContent ?? '');
  };
  walk(document.body);
  return out.join(' ');
};

export async function check({ evaluate, screenshot }, width) {
  const problems = [];
  for (const [state, expected] of STATES) {
    await evaluate((s) => window.__social(s), state);
    await evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const seen = await evaluate(text);
    for (const words of expected) if (!seen.includes(words)) problems.push(`${state}: missing "${words}"`);
    if (await evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${state}: overflows`);
    await screenshot(`05-guardians-${state}`);
  }
  return problems;
}
