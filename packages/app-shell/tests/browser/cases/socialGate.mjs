/**
 * The newcomer's gate in a space that asks for vouches, under Coasys Glow: not enough vouches yet,
 * asking, refused with the count, and let in. At 390px too. `WE_BROWSER_SHOTS` photographs each state.
 */
import { giveReal, real } from '../realExecutor/real.mjs';

export const name = 'The vouches gate: asking, sending, refused, admitted';
export const scenario = 'social:gate';
export const widths = [1280, 390];

const STATES = [
  ['asking', ['This space asks for vouches', 'who know you as a friend', 'Ask to join']],
  ['sending', ['Asking the members.']],
  ['refused', [real?.refused?.reason ?? '2 of 3 vouches counted. Meet more members to get the rest.', 'Ask again']],
  ['admitted', ['You are in', real?.admitted?.reason ?? 'Members vouched for you.', 'Continue']],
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
    await screenshot(`03-join-${state}`);
  }
  return problems;
}
