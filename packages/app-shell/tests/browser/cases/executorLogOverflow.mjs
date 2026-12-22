/** Real overflowing viewer: count selection, automatic poll, scroll-up, append and resume. */
export const name = 'Runtime log preserves a scrolled reader and resumes following';
export const scenario = 'settings:executor-log-overflow';
export const widths = [420, 1100];
export async function check({ click, count, evaluate, profile, scrollTo, screenshot, setViewport }, width) {
  const problems = [];
  await click('we-button:has-text("Show log")');
  const position = () =>
    evaluate(() => {
      const area = document.querySelector('we-scroll-area:has(pre[aria-label="Executor log"])');
      const base = area?.shadowRoot?.querySelector('[part="base"]');
      return base ? { top: base.scrollTop, height: base.clientHeight, total: base.scrollHeight } : null;
    });
  const first = await position();
  if (!first || first.total <= first.height || first.height > 365)
    problems.push('viewer does not overflow within its height cap');
  await scrollTo('we-scroll-area:has(pre[aria-label="Executor log"])', -160);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await profile('act', ['append']);
  if ((await position())?.top >= -24) problems.push('append stole the scrolled-up position');
  await click('we-select[label="Log lines"]');
  await click('[role="option"]:has-text("1000 lines")');
  if (!(await count('pre:has-text("requested 1000 lines")'))) problems.push('line-count change did not reach refresh');
  await evaluate(
    () =>
      new Promise((resolve, reject) => {
        const log = document.querySelector('pre[aria-label="Executor log"]');
        const latest = () =>
          Math.max(0, ...[...(log?.textContent ?? '').matchAll(/lines poll (\d+)/g)].map((match) => Number(match[1])));
        const before = latest();
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error('No automatic poll marker arrived'));
        }, 6000);
        const observer = new MutationObserver(() => {
          if (latest() > before) {
            clearTimeout(timer);
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(log, { subtree: true, childList: true, characterData: true });
      }),
  );
  if ((await position())?.top >= -24) problems.push('automatic poll stole the scrolled-up position');
  await click('we-button:has-text("Follow tail")');
  if (Math.abs((await position())?.top ?? -100) > 24) problems.push('Follow tail did not resume at the newest end');
  await setViewport(width, 720);
  await screenshot?.('executor-log-overflow');
  await click('we-button:has-text("Hide log")');
  return problems;
}
