/**
 * The Coasys in-session first run while the identity cannot be read (`weApp.keys.identityUnknown`):
 * the three identity doors are off, the first says why, "Try again" and "Continue as guest" are the
 * ways on, and no alert repeats the reason.
 */
import { guestRowProblems, readFirstRun } from '../firstRunProbe.mjs';

export const name = 'the Coasys in-session first run while the identity cannot be read';
export const scenario = 'coasys:session-first-run-error';
export const widths = [1200];

const REASON = 'Couldn’t read your identity: the key log is unreadable.';

export async function check({ evaluate, screenshot }) {
  const seen = await readFirstRun(evaluate);
  const problems = guestRowProblems(seen);
  const row = (title) => seen.buttons.find((t) => t.startsWith(title));
  if (!row('Create new identity')?.includes(REASON))
    problems.push(`"Create new identity" does not say why — the buttons say ${JSON.stringify(seen.buttons)}`);
  if (!row('Try again')) problems.push(`no "Try again" row — the buttons say ${JSON.stringify(seen.buttons)}`);
  if (seen.alerts.length) problems.push(`an alert repeats the reason the doors give: ${JSON.stringify(seen.alerts)}`);
  const off = await evaluate(() => {
    const deep = (root, sel) => {
      const found = [...root.querySelectorAll(sel)];
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
      return found;
    };
    const state = {};
    for (const b of deep(document, 'we-button')) {
      const title = (b.textContent ?? '').trim();
      state[title.split('\n')[0].slice(0, 40)] = !!b.disabled || b.hasAttribute('disabled');
    }
    return state;
  });
  const disabled = (title) => Object.entries(off).find(([k]) => k.startsWith(title))?.[1];
  for (const title of ['Create new identity', 'Link to another device', 'Restore with recovery phrase'])
    if (disabled(title) !== true) problems.push(`"${title}" is not drawn off — ${JSON.stringify(off)}`);
  for (const title of ['Try again', 'Continue as guest'])
    if (disabled(title) !== false) problems.push(`"${title}" is not usable — ${JSON.stringify(off)}`);
  await screenshot('session-first-run-error');
  return problems;
}
