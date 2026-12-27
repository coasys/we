/**
 * Settings → Hosted executor with none held: it says so, offers one, and after the press the page
 * shows the executor as Starting.
 */
export const name = 'Hosted executor offers one and then shows it Starting';
export const scenario = 'settings:platform-executor';
export const widths = [420, 1100];

export async function check({ click, count, recorded, screenshot }) {
  const problems = [];
  await click('we-button:has-text("Connect")');
  if (!(await count('text=You have no hosted executor'))) problems.push('the missing executor is not said');
  if (!(await count('we-button:has-text("Get a hosted executor")'))) problems.push('no way to get one');
  await screenshot('executor-none');
  await click('we-button:has-text("Get a hosted executor")');
  const calls = await recorded('__platformCalls');
  if (!calls.some((c) => c.method === 'POST' && c.path === '/v1/executors')) problems.push('no POST /v1/executors');
  if (!(await count('text=Starting'))) problems.push('the executor is not shown as Starting');
  if (!(await count('text=eu1.example.org'))) problems.push('the host is not shown');
  if (await count('text=You have no hosted executor')) problems.push('the no-executor card stays');
  if (await count('text=/pending/i')) problems.push('the internal state word pending is shown');
  await screenshot('executor-starting');
  return problems;
}
