/**
 * "Who can join" in a space's settings, the members' view, under Coasys Glow: the rule open, the rule
 * set to vouches, a request admitted, and a request refused with its reason.
 * `WE_BROWSER_SHOTS` photographs each state.
 */
import { giveReal, real } from '../realExecutor/real.mjs';

export const name = 'Who can join: rule open, rule set, a request admitted, a request refused';
export const scenario = 'social:admission';
export const widths = [1280];

const STATES = [
  ['open', ['Who can join', 'Anyone with the link can join.']],
  [
    'rule',
    [`Joining needs ${real?.ruleSeenByMember?.minCount ?? 2} vouches from members who know the newcomer as a friend.`],
  ],
  ['admitted', ['Ben Test', 'Admitted']],
  // The members' card row is a fixture (the executor keeps no list of refused requests).
  ['refused', ['Cy Test', 'Refused', '2 of 3 vouches counted.']],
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
    await screenshot(`04-admission-${state}`);
  }
  return problems;
}
