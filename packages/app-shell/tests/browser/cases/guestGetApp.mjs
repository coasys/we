/**
 * A guest in Settings is pointed to the app, and nobody else is.
 *
 * Above Log out a guest sees one quiet line saying that an identity of their own on all their devices
 * comes with the app, with a link that opens the deployment's `appDownloadUrl` in a new tab and a button
 * that puts the line away. Log out asks first, and that question carries the same sentence and link
 * ahead of its two buttons. Neither says the guest's posts move to the app: they cannot.
 *
 * The link is only drawn when the seed names an address; without one the sentence stands alone.
 */
export const name = 'a guest is pointed to the app';
export const scenario = 'shell:settings-guest';
export const widths = [1280];
export const scales = [1280];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SENTENCE = 'An identity of your own, on all your devices, comes with the app.';

/** The links to the app, by their address and where they open, through every shadow root. */
const appLinks = (evaluate) =>
  evaluate(() => {
    const out = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.localName === 'we-link' && /get the/i.test(el.textContent ?? '')) {
          out.push({ href: el.href ?? el.getAttribute('href'), target: el.target ?? el.getAttribute('target') });
        }
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return out;
  });

export async function check({ measureText, click, screenshot, evaluate, html }, width) {
  const problems = [];
  const sentence = () => measureText(SENTENCE);
  const moved = (text) => /move|transfer|keep your posts/i.test(text);

  // The quiet line, above Log out.
  await sleep(200);
  await screenshot('guest-settings-line');
  const line = await sentence();
  if (!line || line.w === 0) problems.push('a guest sees no pointer to the app in Settings');
  const links = await appLinks(evaluate);
  if (links.length !== 1) problems.push(`expected one link to the app, found ${links.length}`);
  else {
    if (links[0].href !== 'https://example.org/get-the-app') problems.push(`the link goes to ${links[0].href}`);
    if (links[0].target !== '_blank') problems.push(`the link opens with target ${links[0].target}`);
  }
  const logOut = await measureText('Log out', '#settings-frame we-button');
  if (line && logOut && line.y >= logOut.y) problems.push('the pointer is not above Log out');
  if (moved(await html())) problems.push('the copy promises that something moves to the app');

  // Log out asks first, and the question carries the pointer too.
  await click('#settings-frame we-button:has-text("Log out")');
  await sleep(300);
  await screenshot('guest-logout-question');
  if (!(await measureText('Sign out of this guest account?'))) problems.push('Log out did not ask a guest first');
  const inModal = await measureText(SENTENCE, 'we-modal we-text');
  if (!inModal || inModal.w === 0) problems.push('the sign-out question does not carry the pointer');
  const stay = await measureText('Stay signed in', 'we-modal we-button');
  if (inModal && stay && inModal.y >= stay.y) problems.push('the pointer is not before the buttons');
  const modalLinks = await appLinks(evaluate);
  if (modalLinks.length < 2) problems.push(`the question shows no link to the app (${modalLinks.length} in all)`);
  await click('we-modal we-button:has-text("Stay signed in")');
  await sleep(200);

  // Put away.
  await click('#settings-frame we-button[aria-label="Dismiss"]');
  await sleep(200);
  const after = await sentence();
  if (after && after.w > 0) problems.push('Dismiss left the line in Settings');
  void width;
  return problems;
}
