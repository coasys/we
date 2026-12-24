/**
 * Add a person, under Coasys Glow: my code, waiting for their device, the credential made with their
 * name, and two refusals (a code that ran out, a key that is no longer valid). At 390px too, because
 * two people stand together and use phones. `WE_BROWSER_SHOTS` photographs each state.
 */
import { giveReal, real } from '../realExecutor/real.mjs';

export const name = 'Add a person: my code, waiting, made, refused';
export const scenario = 'social:add-person';
export const widths = [1280, 390];

const STATES = [
  ['start', ['Add a person', 'Your code', 'Copy code']],
  ['waiting', ['Waiting for their device', 'Show them this reply.']],
  ['done', ['Ana Test']],
  ['refused', ['This code has run out. Ask them to show a new one.', 'Start again']],
  ['refused-key', ['Their device was removed from their identity.', 'Start again']],
  ['refused-own', [real?.refusedOwnCode?.message ?? 'This is your own code.', 'Start again']],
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
  await giveReal(evaluate);
  for (const [state, expected] of STATES) {
    await evaluate((s) => window.__social(s), state);
    await evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const seen = await evaluate(text);
    for (const words of expected) if (!seen.includes(words)) problems.push(`${state}: missing "${words}"`);
    if (await evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${state}: overflows`);
    await screenshot(`01-credential-${state}`);
  }
  return problems;
}
