/**
 * The bar of a call this agent is in, with the canvas as the main view: the stage's controls are not on the
 * page, so the bar carries mute and leave (before the switches), and the switch back to the media says
 * "Show call". Mute and leave do what the stage's do.
 */
import { barName, barOrder } from './coasysCallBarWayIn.mjs';

export const name = 'an in-call bar over the canvas: mute and leave stay reachable, and a switch back to the call';
export const scenario = 'coasys:call-bar-in-call-canvas';
export const widths = [900];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await screenshot('coasys-call-bar-in-call-canvas');
  const raw = await barOrder(evaluate);
  // The bar's own controls start at Live; before it are the breadcrumb's.
  const order = raw.map(barName).slice(raw.findIndex((t) => t.includes('Live')));
  const want = ['Live', 'Mute', 'Leave', 'Transcript', 'View', 'Interpretation'];
  if (JSON.stringify(order) !== JSON.stringify(want))
    problems.push(`the bar is ${JSON.stringify(raw)}, wanted ${JSON.stringify(want)}`);
  const labels = await evaluate(() =>
    [...document.querySelectorAll('we-button')].map((b) => b.getAttribute('label') || b.label || ''),
  );
  if (!labels.includes('Show call')) problems.push(`no "Show call" switch (${JSON.stringify(labels)})`);
  const pressed = await evaluate(async () => {
    const click = (test) =>
      [...document.querySelectorAll('we-button')].find((b) => test(b.getAttribute('label') || b.label || ''))?.click();
    click((l) => /^(Mute|Unmute)/.test(l));
    click((l) => /^Leave/.test(l));
    await new Promise((r) => setTimeout(r, 100));
    return { muted: globalThis.__muted === true, left: globalThis.__left === true };
  });
  if (!pressed.muted) problems.push('Mute did not toggle the call audio');
  if (!pressed.left) problems.push('Leave did not leave the call');
  return problems;
}
