/**
 * The bar of a call this agent is in, showing its media (the stage): Live, the switch to the canvas
 * ("Show canvas"), and the side-pane switches. Mute and leave are the stage's own controls (on the page, or
 * in the floating stage while the canvas shows), so the bar has none. One press of the view switch flips the main view, and the switch's label flips
 * with it.
 */
import { barName, barOrder } from './coasysCallBarWayIn.mjs';

export const name = 'an in-call bar over the media: Live, the switch to the canvas, and the pane switches';
export const scenario = 'coasys:call-bar-in-call';
export const widths = [900];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await screenshot('coasys-call-bar-in-call');
  const raw = await barOrder(evaluate);
  // The bar's own controls start at Live; before it are the breadcrumb's.
  const order = raw.map(barName).slice(raw.findIndex((t) => t.includes('Live')));
  const want = ['Live', 'Transcript', 'View', 'Interpretation'];
  if (JSON.stringify(order) !== JSON.stringify(want))
    problems.push(`the bar is ${JSON.stringify(raw)}, wanted ${JSON.stringify(want)}`);
  const view = () =>
    evaluate(
      () =>
        [...document.querySelectorAll('we-button')]
          .map((b) => b.getAttribute('label') || b.label || '')
          .find((l) => l === 'Show canvas' || l === 'Show call') ?? '',
    );
  if ((await view()) !== 'Show canvas') problems.push(`the view switch says "${await view()}", wanted "Show canvas"`);
  await evaluate(async () => {
    const b = [...document.querySelectorAll('we-button')].find(
      (x) => (x.getAttribute('label') || x.label) === 'Show canvas',
    );
    b?.click();
    await new Promise((r) => setTimeout(r, 200));
  });
  if ((await view()) !== 'Show call')
    problems.push(`after a press the view switch says "${await view()}", wanted "Show call"`);
  return problems;
}
