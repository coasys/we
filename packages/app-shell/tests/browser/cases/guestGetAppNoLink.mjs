/**
 * A guest on a deployment whose seed names no `appDownloadUrl` is told to get the app, with no link.
 */
export const name = 'a guest is pointed to the app, without a link';
export const scenario = 'shell:settings-guest-nolink';
export const widths = [1280];
export const scales = [1280];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function check({ measureText, screenshot, evaluate }) {
  const problems = [];
  await sleep(200);
  await screenshot('guest-settings-line-nolink');
  const line = await measureText('To have an identity of your own on all your devices, get the WE app.');
  if (!line || line.w === 0) problems.push('a guest sees no pointer to the app in Settings');
  const links = await evaluate(() => {
    let n = 0;
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.localName === 'we-link' && /get the/i.test(el.textContent ?? '')) n++;
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return n;
  });
  if (links !== 0) problems.push(`drew ${links} link(s) to the app with no address to go to`);
  return problems;
}
