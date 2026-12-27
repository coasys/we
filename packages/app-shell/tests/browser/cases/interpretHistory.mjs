/**
 * The interpretation panel's pass history, over a call with four stored extraction passes: three
 * things found, nothing found, no answer, and a part too long to read.
 *
 * The two endings the executor tells apart from "nothing found" read in their own words and marks:
 * `noAnswer` is a muted minus-circle with a small "Read again" button beside the row, and
 * `doesNotFit` a warning with no button. Pressing "Read again" is the same press as Interpret now,
 * over the same call.
 *
 * `WE_BROWSER_SHOTS=<dir>` photographs the history at rest.
 */
export const name = 'Interpretation history: no-answer rows offer "Read again", too-long rows do not';
export const scenario = 'interpret:history';
export const widths = [390];

const wait = (evaluate, ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** Each row's words, its icon, and its "Read again" buttons, in the order drawn. */
const rows = (evaluate) =>
  evaluate(() => {
    const deep = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) deep(el.shadowRoot, out);
      }
      return out;
    };
    const all = deep(document);
    const wanted = [
      /^3 things found$/,
      /^Nothing found$/,
      /^Nothing found in this part$/,
      /^This part was too long to read$/,
    ];
    const texts = all.filter((el) => el.tagName === 'WE-TEXT' && wanted.some((w) => w.test(el.textContent.trim())));
    return texts.map((t) => {
      // The row is the nearest ancestor that holds an icon.
      let row = t.parentElement ?? t.getRootNode().host;
      while (row && !row.querySelector('we-icon')) row = row.parentElement ?? row.getRootNode().host;
      // Up to the list's own item, so a button beside the row (a sibling of it) is inside.
      let item = row;
      for (let i = 0; i < 3 && item; i++) {
        const buttons = deep(item).filter((e) => e.tagName === 'WE-BUTTON' && /Read again/.test(e.textContent));
        if (buttons.length) break;
        item = item.parentElement ?? item.getRootNode().host;
      }
      const buttons = item
        ? deep(item).filter((e) => e.tagName === 'WE-BUTTON' && /Read again/.test(e.textContent))
        : [];
      const tr = t.getBoundingClientRect();
      return {
        text: t.textContent.trim(),
        icon: row?.querySelector('we-icon')?.getAttribute('name') ?? '',
        again: buttons.length,
        top: Math.round(tr.top),
      };
    });
  });

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await wait(evaluate, 400);
  // The themed box alone (its root is `display: contents`, so its first child), so the picture is the
  // history and not the page around it.
  await screenshot('interpret-history', '[data-we-themed-root] > *');

  const found = await rows(evaluate);
  const texts = found.map((r) => r.text).join('|');
  const expected = 'This part was too long to read|Nothing found in this part|Nothing found|3 things found';
  // Newest first: the part too long, no answer, nothing found, three found.
  if (texts !== expected) problems.push(`the rows read "${texts}", expected "${expected}"`);

  const by = (text) => found.find((r) => r.text === text);
  const noAnswer = by('Nothing found in this part');
  const tooLong = by('This part was too long to read');
  if (noAnswer && noAnswer.icon !== 'minus-circle') problems.push(`the no-answer row's icon is ${noAnswer.icon}`);
  if (noAnswer && noAnswer.again !== 1) problems.push(`the no-answer row has ${noAnswer.again} "Read again" buttons`);
  if (tooLong && tooLong.icon !== 'warning') problems.push(`the too-long row's icon is ${tooLong.icon}`);
  if (tooLong && tooLong.again !== 0) problems.push(`the too-long row has ${tooLong.again} "Read again" buttons`);
  for (const text of ['Nothing found', '3 things found']) {
    const r = by(text);
    if (r && r.again !== 0) problems.push(`"${text}" has a "Read again" button`);
    if (r && r.icon !== 'check-circle') problems.push(`"${text}" has the icon ${r.icon}`);
  }

  const total = await evaluate(() => {
    const deep = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) deep(el.shadowRoot, out);
      }
      return out;
    };
    return deep(document).filter((e) => e.tagName === 'WE-BUTTON' && /Read again/.test(e.textContent)).length;
  });
  if (total !== 1) problems.push(`${total} "Read again" buttons on the page, expected 1`);

  // Pressing it is the interpret press over this call.
  await evaluate(() => {
    const deep = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) deep(el.shadowRoot, out);
      }
      return out;
    };
    deep(document)
      .find((e) => e.tagName === 'WE-BUTTON' && /Read again/.test(e.textContent))
      ?.click();
  });
  await wait(evaluate, 100);
  const pressed = await evaluate(() => globalThis.__interpretPresses ?? []);
  if (pressed.join() !== 'call-1')
    problems.push(`pressing "Read again" interpreted [${pressed.join()}], expected [call-1]`);
  return problems;
}
