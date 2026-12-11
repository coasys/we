/** Runtime's real startup-settings schema and host-only log viewer, not a screenshot mockup. */
export const name = 'Runtime log opens, filters and hides';
export const scenario = 'settings:executor-log';
export const widths = [420, 1100];
export async function check({ click, count, type, screenshot }) {
  const problems = [];
  if (await count('pre[aria-label="Executor log"]')) problems.push('closed panel mounted a viewer');
  await click('we-button:has-text("Show log")');
  if (!(await count('pre[aria-label="Executor log"]'))) problems.push('open panel has no log');
  if (!(await count('text=Network peer connected'))) problems.push('log records missing');
  if (!(await count('we-button:has-text("Open log folder")'))) problems.push('folder action missing');
  await screenshot?.('executor-log-open');
  await type('we-input input', 'peer');
  if (await count('pre:has-text("Executor ready")')) problems.push('text filter retained unrelated record');
  if (!(await count('pre:has-text("Network peer connected")'))) problems.push('text filter removed matching record');
  await click('we-button:has-text("Hide log")');
  if (await count('pre[aria-label="Executor log"]')) problems.push('closed panel retained viewer');
  return problems;
}
