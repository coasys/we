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

/** A call's node on the canvas: it stands for what was interpreted from the call. */
export const CALL_NODE = '.we-graph__node[data-type="origin"] .we-graph__card';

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

/** The graph of the call whose view is open, framed over the Feed canvas: the second graph. */
export const callView = (page) => page.locator('.we-graph').nth(1);

/**
 * Opens a call's graph by the button in the corner of its node, as a person does, unless its view is
 * open already. What a call found is drawn only there. The view is fitted before the press: a press on
 * something outside the canvas would scroll it out from under the pointer. A pointer press on "Fit to
 * view" while a parked call stage covers it would miss, so that button is sent its click directly.
 */
export async function openCall(page) {
  const node = page.locator('.we-graph__node[data-type="origin"]').first();
  await node.locator('.we-graph__card').waitFor({ timeout: SLOW });
  const view = callView(page);
  // A view left open is mounted once the call has been read, a moment after the canvas.
  const open = await view.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );
  if (open) return view;
  await page.locator('.we-graph we-button[title="Fit to view"]').first().dispatchEvent('click');
  // The camera travels to the fit.
  await page.waitForTimeout(1_000);
  await node.getByRole('button', { name: 'Show what it found', exact: true }).click();
  await view.waitFor({ timeout: 30_000 });
  return view;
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
 * Opens a record into the inspector by pressing its card on the canvas. Found inside the canvas's own
 * element: the Interpretation panel lists the same title, earlier in the page. The canvas names no role
 * or label, so its class is the one hold there is.
 *
 * The card is the node whose own title text is exactly `title`. A substring match opens a different
 * record whose title merely contains it. On the real tier a Question "Should we rebuild the sync
 * script?" was the first text containing the Task "Rebuild the sync script", and the inspector then
 * offered Decide, that Question's flow, rather than Build.
 *
 * The node is a zero-size anchor (`.we-graph__node` in `GraphView.scss`): Playwright treats it as
 * hidden, so waiting for the node never ends even when its title attribute is already the title.
 * The box that is visible, and the one the press lands on, is `.we-graph__card` drawn on that anchor.
 *
 * `type` is the record's class, `data-type` on the node (`node.type`). The words in the header are
 * the kind, and `modelLabel` draws both `Task` and `TaskBlock` as "Task", so the header cannot tell
 * them apart. `carrying` is text only the wanted card has, when two cards of one class share a title.
 * `timeout` is the wait for the card; the suite's own test passes a short one. A record a call found is
 * in that call's own view, which is opened when the card is not on the Feed canvas.
 */
export async function openOnCanvas(page, title, { carrying, type, timeout = SLOW } = {}) {
  await showCanvas(page);
  const typed = type ? `[data-type="${cssAttr(type)}"]` : '';
  let nodes = page.locator(`.we-graph__node.we-graph__node--card${typed}`).filter({
    has: page.getByText(title, { exact: true }),
  });
  if (carrying) nodes = nodes.filter({ hasText: carrying });
  const card = nodes.first().locator('.we-graph__card');
  try {
    await card.or(page.locator(CALL_NODE)).first().waitFor({ timeout });
    if (!(await card.count())) await openCall(page);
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
  // Forced: the canvas's surface lies over its cards and finds the card under the pointer itself, so
  // the press lands on the surface at the card's place — as a person's does.
  await card.click({ force: true });
}

/**
 * The call stage's titlebar grip — `data-we-panel-grip` on the "Move panel" handle
 * (`dockRegistry.ts`). Corner grips resize; this one moves the panel.
 */
const STAGE_GRIP = '[data-we-panel-grip="call:stage"]';

/**
 * Parks the in-call stage in the bottom-right before a tray card is dragged.
 *
 * The stage opens centred on the bottom edge and covers the lower tray (nightly coasys-spaces
 * #91692). One drag of its own grip, to the bottom-right landing marker the shell draws while
 * that drag is held. The pointer is what the shell snaps to, and that marker is the corner, so
 * the drop is the corner rather than a full-width lane along the edge.
 *
 * A page that draws no markers — the helper's own test, when it has not planted one — gets a
 * point in that same corner. The shell eases the frame into place after the pointer goes up.
 * The wait is that ease.
 */
export async function parkCallStage(page) {
  const grip = page.locator(STAGE_GRIP);
  await grip.waitFor({ timeout: 30_000 });
  const box = await grip.boundingBox();
  if (!box) throw new Error('the call stage grip has no box');
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  let spot;
  try {
    // Far enough that the drag has started and the shell has drawn its markers.
    const open = await page.evaluate(() => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 }));
    await page.mouse.move(open.x, open.y, { steps: 8 });
    spot = await page.evaluate(async () => {
      const cornerMarker = () => {
        const boxes = [];
        const walk = (root) => {
          for (const el of root.querySelectorAll('*')) {
            boxes.push(el);
            if (el.shadowRoot) walk(el.shadowRoot);
          }
        };
        walk(document);
        let best = null;
        let bestDistance = Infinity;
        const corner = { x: window.innerWidth, y: window.innerHeight };
        for (const el of boxes) {
          const style = getComputedStyle(el);
          if (style.position !== 'fixed' || style.pointerEvents !== 'none') continue;
          if (style.visibility === 'hidden' || style.display === 'none') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width < 60 || rect.height < 48) continue;
          if (rect.width > window.innerWidth * 0.4 || rect.height > window.innerHeight * 0.4) continue;
          const centre = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          if (centre.x < window.innerWidth * 0.62 || centre.y < window.innerHeight * 0.55) continue;
          const distance = (centre.x - corner.x) ** 2 + (centre.y - corner.y) ** 2;
          if (distance < bestDistance) {
            bestDistance = distance;
            best = centre;
          }
        }
        return best;
      };
      // The markers are drawn on the frame after the drag starts. Give that paint a few frames.
      let found = cornerMarker();
      for (let frame = 0; !found && frame < 12; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        found = cornerMarker();
      }
      return found ?? { x: window.innerWidth - 80, y: window.innerHeight - 120 };
    });
    await page.mouse.move(spot.x, spot.y, { steps: 12 });
  } finally {
    await page.mouse.up();
  }
  await page.waitForTimeout(400);
  console.log(`[coasys-spaces] moved the call stage by its grip toward (${Math.round(spot.x)}, ${Math.round(spot.y)})`);
}

/**
 * A point on `card` where a press starts a drag of that card.
 *
 * The graph handles the gesture on `.we-graph__surface`, which is what a press on a card reaches:
 * the node layer sets `pointer-events: none` and the card inherits it. A descendant that turns the
 * pointer back on would take the press itself, so it is not a place to drag from. The centre is
 * tried first, then the upper third, then the top-left. The first one whose hit is the surface,
 * and which lies in the card's box, is the point.
 *
 * Still covered, this throws and names the element on the centre, instead of waiting on a placement
 * that will never be written. Moving the call stage out of the way is `parkCallStage`, done once
 * before this is asked.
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
  console.log(`[coasys-spaces] drag "${title}" from its ${read.point.name}${covered}`);
  return read.point;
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
