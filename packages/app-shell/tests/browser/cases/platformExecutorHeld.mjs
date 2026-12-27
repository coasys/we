/** Settings → Hosted executor when the platform has paused it: the state and the line say Paused. */
export const name = 'Hosted executor shows a held one as Paused';
export const scenario = 'settings:platform-executor-held';
export const widths = [420, 1100];

export async function check({ click, count, screenshot }) {
  const problems = [];
  await click('we-button:has-text("Connect")');
  if (!(await count('text=Paused'))) problems.push('the state is not Paused');
  if (!(await count('text=Your hosted executor is paused'))) problems.push('the paused line is missing');
  if (await count('we-button:has-text("Get a hosted executor")')) problems.push('a held executor offers another');
  if (await count('text=/held/i')) problems.push('the internal state word held is shown');
  await screenshot('executor-paused');
  return problems;
}
