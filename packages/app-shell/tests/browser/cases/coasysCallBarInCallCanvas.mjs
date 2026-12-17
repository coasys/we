/**
 * The bar of a call this agent is in, with the canvas as the main view: the page places no stage, so the call's
 * floating stage (the call module's, with its own mute and leave) is up in its corner and the bar carries
 * none of those controls — Live and the switches only, the view switch saying "Show call". The floating stage
 * is the module's panel, which this scenario does not host; what it pins is that the bar does not duplicate it.
 */
import { barName, barOrder } from './coasysCallBarWayIn.mjs';

export const name = 'an in-call bar over the canvas: no mute or leave of its own, and a switch back to the call';
export const scenario = 'coasys:call-bar-in-call-canvas';
export const widths = [900];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await screenshot('coasys-call-bar-in-call-canvas');
  const raw = await barOrder(evaluate);
  // The bar's own controls start at Live; before it are the breadcrumb's.
  const order = raw.map(barName).slice(raw.findIndex((t) => t.includes('Live')));
  const want = ['Live', 'Transcript', 'View', 'Interpretation'];
  if (JSON.stringify(order) !== JSON.stringify(want))
    problems.push(`the bar is ${JSON.stringify(raw)}, wanted ${JSON.stringify(want)}`);
  const labels = await evaluate(() =>
    [...document.querySelectorAll('we-button')].map((b) => b.getAttribute('label') || b.label || ''),
  );
  if (!labels.includes('Show call')) problems.push(`no "Show call" switch (${JSON.stringify(labels)})`);
  for (const l of labels) {
    if (/^(Mute|Unmute|Leave)/.test(l)) problems.push(`the bar carries "${l}", which the floating stage has`);
  }
  return problems;
}
