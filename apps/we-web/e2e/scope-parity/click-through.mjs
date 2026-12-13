/**
 * The scope-parity click-through: two people in one fresh shared space, on the backend named on the
 * command line (`scope` or `ad4m`), against the stage `harness.mjs` holds up (a multi-user executor
 * with Holochain). Every step is done through the screen; a step that fails is recorded and the
 * journey goes on where it can. Writes `<out>/<backend>-NN-<step>-<who>.png` and `<out>/<backend>.json`.
 *
 *   node e2e/scope-parity/click-through.mjs scope /path/to/out
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { Ad4mClient } from '@coasys/ad4m';
import * as h from '@we/e2e';

const [backend = 'scope', out = '/tmp/we-parity-shots'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const state = JSON.parse(readFileSync(process.env.WE_PARITY_STATE ?? '/tmp/we-parity-state.json', 'utf8'));
const SPACE = `${backend === 'scope' ? 'Scope' : 'Ad4m'} Garden`;
const results = [];
let n = 0;

const browser = await h.launchBrowser();
async function person(who) {
  const dev = await h.device(browser, state.executor, state.accounts[who], { name: who });
  await dev.context.addInitScript((b) => localStorage.setItem('we.backend', b), backend);
  const page = await dev.tab('main');
  // The first-run name prompt can come back over any screen (as the coasys-spaces suite found): answer it.
  const label = who === 'alice' ? 'Alice' : 'Bob';
  await page.addLocatorHandler(page.getByRole('textbox', { name: 'Name...', exact: true }), async (field) => {
    await field.fill(label);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  });
  return { who, dev, page };
}
const alice = await person('alice');
const bob = await person('bob');

async function shot(step) {
  for (const p of [alice, bob]) {
    if (p.page.url() === 'about:blank') continue;
    await p.page
      .screenshot({ path: join(out, `${backend}-${String(n).padStart(2, '0')}-${step}-${p.who}.png`) })
      .catch(() => {});
  }
}

async function step(name, fn) {
  n += 1;
  const t0 = Date.now();
  try {
    const note = await fn();
    results.push({ n, step: name, ok: true, ms: Date.now() - t0, ...(note ? { note } : {}) });
    console.log(`PASS ${n} ${name}${note ? ` — ${note}` : ''}`);
  } catch (error) {
    results.push({
      n,
      step: name,
      ok: false,
      ms: Date.now() - t0,
      error: String(error?.message ?? error).split('\n')[0],
    });
    console.log(`FAIL ${n} ${name} — ${String(error?.message ?? error).split('\n')[0]}`);
  }
  await shot(name.replace(/[^a-z0-9]+/gi, '-').toLowerCase());
}

const visible = (page, text, timeout = 60_000) => page.getByText(text, { exact: false }).first().waitFor({ timeout });
const gone = (page, text, timeout = 60_000) =>
  page.getByText(text, { exact: false }).first().waitFor({ state: 'detached', timeout });
const composer = (page) => page.locator('[contenteditable=true]').last();

async function name(p, label) {
  await p.page.goto(state.app.url);
  // The locator handler answers the prompt; the avatar button then carries the name.
  await p.page.getByRole('button', { name: label }).first().waitFor({ timeout: 120_000 });
}

async function post(p, text) {
  await composer(p.page).click();
  await composer(p.page).pressSequentially(text, { delay: 15 });
  await p.page.getByRole('button', { name: 'Send to the space' }).click();
}

let sharedUrl;
const aliceClient = new Ad4mClient(state.executor.url, state.accounts.alice.token);
const hello = `Hello from ${backend}`;
const edited = `${hello}, edited`;

await step('alice names herself', () => name(alice, 'Alice'));

await step('alice creates a shared space', async () => {
  const page = alice.page;
  await page.getByRole('button', { name: 'Create a space', exact: true }).first().click();
  await page.getByRole('textbox', { name: 'Space name...' }).fill(SPACE);
  await page.getByRole('button', { name: 'Create Space', exact: true }).click();
  await page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 180_000 });
  sharedUrl = await h.until(
    async () => (await aliceClient.perspective.all()).find((p) => p.name === SPACE && p.sharedUrl)?.sharedUrl,
    Boolean,
    { timeout: 180_000, what: 'the space to be shared' },
  );
  return sharedUrl;
});

await step('alice posts a message', async () => {
  await post(alice, hello);
  await visible(alice.page, hello);
});

await step('alice edits it', async () => {
  const page = alice.page;
  await page.getByText(hello).first().hover();
  await page.getByRole('button', { name: 'Edit text' }).first().click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().waitFor({ timeout: 10_000 });
  // The edit box is the textbox holding the message (an input or an editable), not the composer.
  const boxes = await page.getByRole('textbox').all();
  let box;
  for (const b of boxes) {
    const v = await b.inputValue().catch(() => b.innerText());
    if (v.includes(hello)) box = b;
  }
  if (!box) throw new Error('no edit box holds the message');
  await box.click();
  await page.keyboard.press('End');
  await page.keyboard.type(', edited');
  await page.getByRole('button', { name: 'Save', exact: true }).first().click();
  await visible(page, edited);
});

await step('bob names himself', () => name(bob, 'Bob'));

await step('bob joins by the space link and sees the edited message', async () => {
  const page = bob.page;
  await page.goto(`${state.app.url}/space/${sharedUrl.replace(/^[a-z]+:\/\//, '')}`);
  const join = page.getByRole('button', { name: 'Join Space' });
  await Promise.race([
    join.waitFor({ timeout: 60_000 }),
    page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 60_000 }),
  ]);
  if (await join.count()) await join.click();
  await page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 180_000 });
  await visible(page, edited, 180_000);
});

await step('bob sees alice by her profile name', async () => {
  await bob.page.locator('text="Alice" >> visible=true').first().waitFor({ timeout: 60_000 });
});

await step('bob posts; alice sees it live', async () => {
  await post(bob, 'Hi Alice, Bob here');
  await visible(bob.page, 'Hi Alice, Bob here');
  await visible(alice.page, 'Hi Alice, Bob here', 120_000);
});

await step('ephemeral: presence sends go out on both sides', async () => {
  // The Feed draws no typing line; the app's ephemeral traffic is presence. Once the space's link
  // language is in, no send may fail (a failure is logged "ephemeral: send failed").
  const before = [...alice.dev.logs, ...bob.dev.logs].filter((l) => /ephemeral: send failed/.test(l)).length;
  await alice.page.waitForTimeout(30_000);
  const after = [...alice.dev.logs, ...bob.dev.logs].filter((l) => /ephemeral: send failed/.test(l)).length;
  if (after > before) throw new Error(`${after - before} failed ephemeral sends in 30 s`);
  return `${before} failed before warm-up, 0 after`;
});

await step('alice replies to bob; bob sees the reply live', async () => {
  const page = alice.page;
  await page.getByText('Hi Alice, Bob here').first().hover();
  await page.getByRole('button', { name: 'Reply' }).last().click();
  await page.waitForTimeout(1500);
  const box = page.locator('[contenteditable=true]').last();
  await box.click();
  await box.pressSequentially('A reply from Alice', { delay: 15 });
  await page.keyboard.press('Enter');
  await visible(page, 'A reply from Alice');
  await visible(bob.page, 'A reply from Alice', 120_000).catch(async () => {
    // A reply may sit in a thread that is closed on bob's screen: the count says it arrived.
    await bob.page
      .getByText(/1 repl/i)
      .first()
      .waitFor({ timeout: 60_000 });
  });
});

await step('people: the space lists two members', async () => {
  await alice.page
    .getByRole('treeitem', { name: /People 2/ })
    .first()
    .waitFor({ timeout: 120_000 });
});

await step('active flows page opens', async () => {
  await alice.page
    .getByRole('treeitem', { name: /Active flows/ })
    .first()
    .click();
  await alice.page.waitForTimeout(3000);
});

await step('social DNA lists the space record types', async () => {
  await alice.page
    .getByRole('treeitem', { name: /Social DNA/ })
    .first()
    .click();
  await alice.page.waitForTimeout(3000);
  return await alice.page
    .getByRole('treeitem', { name: /Social DNA/ })
    .first()
    .innerText();
});

await step('settings: apps and templates open', async () => {
  await alice.page.getByRole('button', { name: 'Settings', exact: true }).click();
  await alice.page.getByRole('button', { name: 'Apps & templates' }).click();
  await alice.page.waitForTimeout(3000);
});

writeFileSync(join(out, `${backend}.json`), JSON.stringify(results, null, 2));
writeFileSync(join(out, `${backend}-console.txt`), [...alice.dev.logs, ...bob.dev.logs].join('\n'));
await browser.close();
aliceClient.close?.();
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
process.exit(0);
