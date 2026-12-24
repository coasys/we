/**
 * After a restart the saved public URL is re-checked in the background, and the dashboard does not
 * wait for it. When that check fails, the dashboard stays, with a warning and Verify again.
 */
export const name = 'hosting dashboard stays when the background reachability check fails';
export const scenario = 'hosting:dashboard-unreachable';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click }) {
  const problems = [];
  const text = () => evaluate(() => document.getElementById('mount').textContent);
  const page = await text();
  if (!page.includes('Hosting dashboard')) problems.push('dashboard not shown');
  if (page.includes('Connect your host to the internet')) problems.push('fell back to the reachability step');
  const warning = 'Your host isn’t reachable at https://host.example:12001: WSS did not answer within 10 s.';
  if (!(await measureText(warning))) problems.push('reachability warning missing');
  const overflow = await evaluate(() => {
    const e = document.getElementById('mount');
    return e.scrollWidth > e.clientWidth;
  });
  if (overflow) problems.push('warning overflows the surface');
  // The whole dashboard card, so the picture shows the warning is on the dashboard.
  await evaluate(() => {
    let el = document.querySelector('we-alert');
    while (el && el.id !== 'mount') {
      const s = getComputedStyle(el);
      if (
        parseFloat(s.borderTopLeftRadius) > 8 &&
        s.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        el.tagName !== 'WE-ALERT'
      )
        break;
      el = el.parentElement;
    }
    el?.setAttribute('data-shot', 'dashboard');
  });
  await screenshot('settings-unreachable', '[data-shot="dashboard"]');
  await click('we-button:text-is("Verify again")');
  const recheck = await evaluate(() => document.body.getAttribute('data-hosting-recheck'));
  if (recheck === null) problems.push('Verify again does not re-check');
  if (!(await text()).includes('Hosting dashboard')) problems.push('Verify again left the dashboard');
  return problems;
}
