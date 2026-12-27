/** Runtime's real startup-settings schema and host-only log viewer, not a screenshot mockup. */
export const name = 'Runtime log opens, filters and hides';
export const scenario = 'settings:executor-log';
export const widths = [420, 1100];
export async function check({ click, count, measure, type, screenshot, profile, setViewport }, width) {
  const problems = [];
  if (await count('pre[aria-label="Executor log"]')) problems.push('closed panel mounted a viewer');
  await click('we-button:has-text("Refresh filter status")');
  if (!(await count('text=Live filter status could not be read: method not found')))
    problems.push('closed viewer hides filter status error');
  await profile('act', ['clearFilterError']);
  await click('we-button:has-text("Show log")');
  if (!(await count('pre[aria-label="Executor log"]'))) problems.push('open panel has no log');
  if (!(await count('text=Network peer connected'))) problems.push('log records missing');
  if (!(await count('we-button:has-text("Open log folder")'))) problems.push('folder action missing');
  if (!(await count('we-button:has-text("Debug everything for 30 minutes")')))
    problems.push('live debug action missing');
  if (!(await count('we-button:has-text("Revert live filter now")'))) problems.push('explicit live revert missing');
  if (!(await count('text=Automatically reverts at 2026-12-11T15:00:00Z'))) problems.push('live expiry status missing');
  const normal = (await measure('pre[aria-label="Executor log"]')).color;
  for (const level of ['ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE']) {
    if ((await count(`pre span[data-level="${level}"]:text-is("${level}")`)) !== 1)
      problems.push(`missing or duplicate ${level} label`);
    const label = (await measure(`pre span[data-level="${level}"]`)).color;
    const message = (await measure(`pre span[data-log-message="${level}"]`)).color;
    if (message !== (level === 'WARN' || level === 'ERROR' ? label : normal))
      problems.push(`unexpected ${level} message color`);
  }
  await setViewport(width, 720);
  await screenshot?.('executor-log-open');
  await type('we-input input', 'peer');
  if (await count('pre:has-text("Executor ready")')) problems.push('text filter retained unrelated record');
  if (!(await count('pre:has-text("Network peer connected")'))) problems.push('text filter removed matching record');
  await click('we-button:has-text("Hide log")');
  if (await count('pre[aria-label="Executor log"]')) problems.push('closed panel retained viewer');
  return problems;
}
