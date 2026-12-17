/**
 * The bar of a made canvas says its title, and has no Link all (that is for a call's canvas).
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name = "the canvas bar: a made canvas's title";
export const scenario = 'coasys:call-ux-bar-made';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 600)));
  await screenshot('call-ux-bar-made');
  const text = await evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  if (!text.includes('Launch plan')) problems.push(`the canvas's title is not shown: "${text}"`);
  if (text.includes('Link all')) problems.push(`a made canvas has Link all: "${text}"`);
  return problems;
}
