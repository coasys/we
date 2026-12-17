/**
 * The bar of the space's own canvas says "Space canvas" with a "root" badge, and has no Link all.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name = "the canvas bar: the space's canvas, with its root badge";
export const scenario = 'coasys:call-ux-bar-space';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 600)));
  await screenshot('call-ux-bar-space');
  const text = await evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  if (!text.includes('Space canvas')) problems.push(`"Space canvas" is not shown: "${text}"`);
  if (!/\broot\b/.test(text)) problems.push(`no root badge: "${text}"`);
  if (text.includes('Link all')) problems.push(`the space's canvas has Link all: "${text}"`);
  return problems;
}
