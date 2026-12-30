/**
 * Opening a record from the canvas. On its own, with no other import: the suite's unit test loads it
 * without a built workspace, and `steps.mjs` re-exports it for the verticals.
 *
 * The wait is the same length as `SLOW` in `context.mjs`. Repeated here so this file stays free of
 * that module, which pulls in the executor client.
 */
const SLOW = process.env.COASYS_SPACES_TIER === 'real' ? 600_000 : 120_000;

/** A value inside a CSS attribute selector. Class names are identifiers; quotes still have to be data. */
function cssAttr(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * A page of the space by its row in one of the sidebar's trees (the Space list by default), as a
 * person opens it. The same lookup as `treeRow` in `steps.mjs`, which this file may not import.
 */
const pressRow = (page, name, tree = 'This space') =>
  page
    .locator('we-tree')
    .filter({ has: page.getByRole('tree', { name: tree, exact: true }) })
    .getByRole('treeitem', { name })
    .first()
    .click();

/**
 * The canvas is a page of the space (`/canvas`), opened from the root row of the Knowledge tree: the
 * space itself, named as the space is, the first row of its tree.
 */
export const showCanvas = (page) =>
  page
    .locator('we-tree')
    .filter({ has: page.getByRole('tree', { name: 'Knowledge', exact: true }) })
    .getByRole('treeitem')
    .first()
    .click();

/** The Feed page, opened from its row: the way back from the canvas. */
export const showFeed = (page) => pressRow(page, /^Feed\b/);

/** The call's own page, from the call's row in the tree. The row is named for the call: "Call Live" while it runs. */
export const openCallPage = async (page, name = 'Call Live') => {
  // The tree starts closed: a call is a row of the Calls group, so the group is opened first (if it is not).
  const calls = page
    .locator('we-tree')
    .filter({ has: page.getByRole('tree', { name: 'This space', exact: true }) })
    .getByRole('treeitem', { name: /^Calls\b/ })
    .first();
  await calls.waitFor({ timeout: 60_000 });
  if ((await calls.getAttribute('aria-expanded')) !== 'true') await calls.locator('[part="caret"]').click();
  await pressRow(page, name);
};

/**
 * One side pane of the call page, by the switch in its bar: "Transcript" or "Interpretation". Switched on
 * unless it is on already; the switch's state is `aria-pressed`. A call opens with the Interpretation on, and
 * the Transcript too while it is live.
 */
export async function showPane(page, label) {
  const name = new RegExp(`^${label}\\b`);
  const button = page.getByRole('button', { name }).first();
  await button.waitFor({ timeout: 60_000 });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  await page.getByRole('button', { name, pressed: true }).first().waitFor({ timeout: 30_000 });
}

/**
 * The call page's main view: `'canvas'` or `'media'` (the stage). One button in the bar swaps them, named for
 * what a press shows ("Show canvas" or "Show call"), and only somebody in the call has it: a call nobody here
 * is in has no media, so the canvas is all there is. Pressed only when the page is not showing it already.
 */
export async function showMainView(page, view) {
  const press = view === 'canvas' ? 'Show canvas' : 'Show call';
  const button = page.getByRole('button', { name: press, exact: true }).first();
  // The page may still be drawing its bar: either switch says which main view is up.
  await page
    .getByRole('button', { name: /^Show (canvas|call)$/ })
    .first()
    .or(page.locator('.we-graph').first())
    .first()
    .waitFor({ timeout: 60_000 });
  if (await button.isVisible()) await button.click();
  if (view === 'canvas') await page.locator('.we-graph').first().waitFor({ timeout: 30_000 });
  else await page.getByRole('button', { name: 'Show canvas', exact: true }).first().waitFor({ timeout: 30_000 });
}

/** A call's canvas, the page's main view: the graph is drawn. Everything extracted from the call is drawn there. */
export const showThisCall = (page) => showMainView(page, 'canvas');

/**
 * Accepts a find from the Interpretation pane, the one beside the canvas: its own "Accept" button, in the
 * card of the suggestion with this title. Returns where the pane's button was, so a caller can say the pane
 * is beside the canvas and not over it.
 */
export async function acceptInPane(page, title) {
  const canvas = await page.locator('.we-graph').first().boundingBox();
  const card = page
    .locator('*')
    .filter({ has: page.getByText(title, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Accept', exact: true }) })
    .last();
  const accept = card.getByRole('button', { name: 'Accept', exact: true }).first();
  await accept.waitFor({ timeout: 30_000 });
  const box = await accept.boundingBox();
  await accept.click();
  return { canvas, accept: box };
}

/** The canvas's "Fit to view" button: a card can lie under the sidebar until the view is framed on them all. */
export const fitView = (page) => page.locator('[title="Fit to view"], [aria-label="Fit to view"]').first().click();

/**
 * A picture of the page for the review, when `COASYS_SPACES_SHOTS` names a folder. 1280 wide. Nothing
 * asserts on it and nothing is written without the variable.
 */
export async function shoot(page, name, width = 1280) {
  const dir = process.env.COASYS_SPACES_SHOTS;
  if (!dir) return;
  const before = page.viewportSize() ?? { width, height: 860 };
  await page.setViewportSize({ width, height: before.height });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/${name}.png` });
  // The window goes back to what it was, so the steps after a picture are measured in the same window.
  if (before.width !== width) {
    await page.setViewportSize(before);
    await page.waitForTimeout(400);
  }
}

/**
 * Presses a button of the canvas page by its name: the view bar's ("Link all to space canvas") or a
 * card's own ("Link to space canvas"), the second one's name being its `title`.
 */
export const canvasButton = (page, name) => page.getByRole('button', { name, exact: true }).first();

/**
 * Whether the crumbs of the canvas's path strip are on the page left to right on one line, as "<space> ›
 * <call> › Canvas" reads. Each is found by its text.
 */
export async function pathStripReads(page, labels) {
  await page.getByText(labels.at(-1), { exact: true }).first().waitFor({ timeout: 30_000 });
  // The same words are in the tree too, so every match counts; a trail is one that reads along a line.
  const boxesOf = async (label) =>
    (await Promise.all((await page.getByText(label, { exact: true }).all()).map((el) => el.boundingBox()))).filter(
      Boolean,
    );
  const all = await Promise.all(labels.map(boxesOf));
  const follow = (from, i) =>
    i === labels.length ||
    all[i].some((box) => box.x > from.x && Math.abs(box.y - from.y) < box.height && follow(box, i + 1));
  return all[0].some((first) => follow(first, 1));
}

/**
 * Where each card of the Feed canvas is, in the graph's own coordinates, which the camera does not
 * change: node id to its transform.
 */
export async function feedPositions(page) {
  const nodes = await page
    .locator('.we-graph')
    .first()
    .locator('.we-graph__node')
    .evaluateAll((drawn) => drawn.map((node) => [node.dataset.id, node.style.transform]));
  const positions = Object.fromEntries(nodes.filter(([id]) => id));
  // Fewer entries than nodes would compare equal while a node nobody recorded moved.
  if (Object.keys(positions).length !== nodes.length) {
    throw new Error(`The Feed canvas has ${nodes.length} nodes, not all of them told apart by data-id.`);
  }
  return positions;
}

/**
 * The visible card of the record titled exactly `title` on the canvas the page shows, once it is
 * drawn. Found inside the canvas's own element: the Interpretation panel lists the same title,
 * earlier in the page. The canvas names no role or label, so its class is the one hold there is.
 *
 * The card is the node whose own title text is exactly `title`. A substring match finds a different
 * record whose title merely contains it. On the real tier a Question "Should we rebuild the sync
 * script?" was the first text containing the Task "Rebuild the sync script", and the inspector then
 * offered Decide, that Question's flow, rather than Build. The stub writes a Task and an ActionItem
 * from the same line, so a title alone can match two cards: give `type`.
 *
 * The node is a zero-size anchor (`.we-graph__node` in `GraphView.scss`): Playwright treats it as
 * hidden, so waiting for the node, or for text inside it, never ends even when the card is drawn.
 * The box that is visible is `.we-graph__card` drawn on that anchor, and that is what this answers.
 *
 * `type` is the record's class, `data-type` on the node (`node.type`). The words in the header are
 * the kind, and `modelLabel` draws both `Task` and `TaskBlock` as "Task", so the header cannot tell
 * them apart. `carrying` is text only the wanted card has, when two cards of one class share a title.
 * `timeout` is the wait for the card. Throws, naming every card's title, when no card comes in time.
 */
export async function canvasCard(page, title, { carrying, type, timeout = SLOW } = {}) {
  const typed = type ? `[data-type="${cssAttr(type)}"]` : '';
  let nodes = page.locator(`.we-graph__node.we-graph__node--card${typed}`).filter({
    has: page.getByText(title, { exact: true }),
  });
  if (carrying) nodes = nodes.filter({ hasText: carrying });
  const card = nodes.first().locator('.we-graph__card');
  try {
    await card.waitFor({ timeout });
  } catch (error) {
    const titles = await page
      .locator('.we-graph__node')
      .evaluateAll((els) => els.map((el) => el.getAttribute('title')).filter(Boolean));
    const which = [`"${title}"`, type ? `of type ${type}` : '', carrying ? `carrying "${carrying}"` : '']
      .filter(Boolean)
      .join(' ');
    throw new Error(`No canvas card titled exactly ${which}. The canvas has: ${titles.join(' | ') || '(none)'}`, {
      cause: error,
    });
  }
  return card;
}

/**
 * Opens a record into the inspector by pressing its card on the canvas, the card {@link canvasCard}
 * finds (`type`, `carrying` and `timeout` are its; the suite's own test passes a short timeout). The
 * card is looked for on the space's own canvas, the page this opens; `open` is another way there (an
 * async function of the page), or `null` when the page already shows the canvas wanted, as a call's does.
 */
export async function openOnCanvas(page, title, { carrying, type, timeout = SLOW, open = showCanvas } = {}) {
  if (open) await open(page);
  const card = await canvasCard(page, title, { carrying, type, timeout });
  // The canvas's surface lies over its cards and finds the card under the pointer itself, so the press
  // lands on the surface at the card's place, as a person's does. At a point the floating call window
  // does not cover: the window stays up over a canvas in a call, and a person presses what they see.
  // A double-click: a single press only selects a card, and it is the double-click that opens it in
  // the inspector.
  const { x, y } = await pointOnCard(page, card, title);
  await page.mouse.dblclick(x, y);
}

/**
 * A point on `card` where a press reaches that card: a click that opens it, or the start of a drag.
 *
 * The graph handles the gesture on `.we-graph__surface`, which is what a press on a card reaches:
 * the node layer sets `pointer-events: none` and the card inherits it. A descendant that turns the
 * pointer back on would take the press itself, so it is not a place to drag from. The centre is
 * tried first, then the upper third, then the top-left. The first one whose hit is the surface,
 * and which lies in the card's box, is the point.
 *
 * Still covered, this throws and names the element on the centre, instead of waiting on a placement
 * that will never be written.
 *
 * @returns {{ name: string, x: number, y: number }} viewport coordinates for `page.mouse`
 */
export async function pointOnCard(page, card, title = 'the card') {
  const read = await readCard(card);
  if (!read.point) {
    throw new Error(
      `"${title}" is covered at its centre, its upper third and its top-left; the centre is under ${read.cover}`,
    );
  }
  const covered = read.point.name === 'centre' ? '' : `; the centre is under ${read.centreCover}`;
  console.log(`[coasys-spaces] press "${title}" at its ${read.point.name}${covered}`);
  return read.point;
}

/**
 * The first of `records` whose card a person can press, for a step that may take any of them.
 *
 * The real model makes as many records as it likes and the canvas lays their cards out in a grid, so
 * the floating call window (a full panel over the canvas) covers a different card from run to run.
 * Each record is tried in order with the same test `pointOnCard` makes: `cardFor(record)` is its card,
 * and the first with a free point wins. A record with no card on the canvas yet is passed over.
 * None can be pressed: this throws, naming each title and what covers it.
 *
 * @returns {Promise<object>} the record
 */
export async function firstPressableCard(page, records, cardFor) {
  const refused = [];
  for (const record of records) {
    const card = cardFor(record);
    if ((await card.count()) === 0) {
      refused.push(`"${record.title}" has no card on the canvas`);
      continue;
    }
    const read = await readCard(card.first());
    if (read.point) return record;
    refused.push(`"${record.title}" is under ${read.cover}`);
  }
  throw new Error(`No interpreted record has a card a person can press: ${refused.join('; ') || 'no records'}`);
}

/**
 * Where a drag of `card`, pressed at `from`, is released so that it ends on the canvas it started on.
 *
 * A release over anything that is not that graph's own surface is not a move. The call's view is
 * framed over the Feed canvas, and the Feed canvas is a drop zone: a card let go over the view's
 * title bar is carried to the Feed, `GraphView.solid.tsx` `endCarry` puts it back and `nodeDragEnd`
 * is not reported, so no Placement is written (nightly coasys-spaces 2026-12-12: a card near the top
 * of the view, a fixed 100 px upward drag, a release at y 117 on the title bar).
 *
 * The wish is `from` moved by (`dx`, `dy`). It is clamped into the surface's box, inset by `margin`.
 * A point must be the surface itself under `elementFromPoint` (not the parked stage, not a panel)
 * and at least `least` px from `from`; the wish is tried first, then the same move mirrored
 * vertically, then the surface's centre. None fits: this throws and names what covers the wish.
 *
 * @returns {Promise<{ x: number, y: number }>} viewport coordinates for `page.mouse`
 */
export async function dropPointOnCanvas(page, card, from, { dx = 40, dy = -100, margin = 24, least = 30 } = {}) {
  const read = await card.evaluate(
    (el, args) => {
      const surface = el.closest('.we-graph')?.querySelector('.we-graph__surface') ?? null;
      if (!surface) return { error: 'the card is not inside a graph with a surface' };
      const box = surface.getBoundingClientRect();
      const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
      const inside = (x, y) => ({
        x: clamp(x, box.left + args.margin, box.right - args.margin),
        y: clamp(y, box.top + args.margin, box.bottom - args.margin),
      });
      const candidates = [
        inside(args.from.x + args.dx, args.from.y + args.dy),
        inside(args.from.x + args.dx, args.from.y - args.dy),
        { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      ];
      const hit = (point) => {
        const found = document.elementFromPoint(point.x, point.y);
        if (found === surface) return '';
        const cls = typeof found?.className === 'string' ? found.className.trim().split(/\s+/)[0] : '';
        return found ? `${found.tagName.toLowerCase()}${cls ? `.${cls}` : ''}` : 'nothing';
      };
      const covers = [];
      for (const point of candidates) {
        const cover = hit(point);
        const far = Math.hypot(point.x - args.from.x, point.y - args.from.y) >= args.least;
        if (!cover && far) return { point };
        covers.push(cover || 'too near the press');
      }
      return {
        error: `no free point on the canvas surface (${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}) to drop at; tried ${covers.join(', ')}`,
      };
    },
    { from, dx, dy, margin, least },
  );
  if (read.error) throw new Error(read.error);
  return read.point;
}

/**
 * Which sample point is the surface inside the card's box.
 * Runs in the page: `elementFromPoint` is the same hit the next press will land on.
 */
function readCard(card) {
  return card.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const inset = (span) => Math.min(16, Math.max(4, span / 5));
    const samples = [
      { name: 'centre', x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      { name: 'upper third', x: rect.left + rect.width / 2, y: rect.top + rect.height / 6 },
      { name: 'top-left', x: rect.left + inset(rect.width), y: rect.top + inset(rect.height) },
    ];

    const surface = el.closest('.we-graph')?.querySelector('.we-graph__surface') ?? null;

    const parentOf = (node) => {
      if (node.parentElement) return node.parentElement;
      if (node.parentNode instanceof ShadowRoot) return node.parentNode.host;
      return null;
    };

    /** The surface itself, and the point is inside the card's box. A card's own descendant is not. */
    const onSurface = (hit, x, y) =>
      Boolean(surface) && hit === surface && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;

    const inView = (x, y) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;

    /** Tag, up to three classes, and the aria-label — of the hit, or the nearest ancestor that has either. */
    const describe = (hit) => {
      let node = hit;
      while (node && node.nodeType === 1) {
        const cls = typeof node.className === 'string' ? node.className.trim() : '';
        const label = node.getAttribute('aria-label');
        if (cls || label) {
          const classes = cls
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 3)
            .map((name) => `.${name}`)
            .join('');
          return `${node.tagName.toLowerCase()}${classes}${label ? `[aria-label="${label}"]` : ''}`;
        }
        node = parentOf(node);
      }
      return hit?.tagName ? hit.tagName.toLowerCase() : 'nothing';
    };

    const hitAt = (x, y) => (inView(x, y) ? document.elementFromPoint(x, y) : null);

    let centreCover = 'nothing';
    for (const sample of samples) {
      const hit = hitAt(sample.x, sample.y);
      if (sample.name === 'centre') centreCover = onSurface(hit, sample.x, sample.y) ? '' : describe(hit);
      if (onSurface(hit, sample.x, sample.y)) {
        return { point: sample, cover: centreCover || describe(hit), centreCover };
      }
    }

    const centre = samples[0];
    const coverHit = hitAt(centre.x, centre.y);
    const cover = coverHit ? describe(coverHit) : 'nothing';
    return { point: null, cover, centreCover: cover };
  });
}
