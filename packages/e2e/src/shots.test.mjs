/**
 * The picture and structure comparison, the names and the manifest of a view run (`shots.mjs`,
 * `compare.mjs`), and the parts that need a real page (`settle`, `viewShot`, masks) in Chrome.
 * No executor.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';

import { CHANGED_A_LOT, comparePixels, diffText, judge } from './compare.mjs';
import { launchBrowser } from './browser.mjs';
import { chromeCandidates } from './env.mjs';
import {
  directorySize,
  Manifest,
  normalizeAria,
  pngSize,
  sampleMemory,
  settle,
  shotKey,
  SIZES,
  viewShot,
} from './shots.mjs';

/** A PNG of `width` by `height` in one colour, with `paint(x, y)` allowed to return another `[r, g, b]`. */
function png(width, height, paint = () => null) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y) ?? [240, 240, 240];
      row.set([r, g, b, 255], 1 + x * 4);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const tmp = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'we-e2e-shots-test-'));
  tmp.push(dir);
  return dir;
};
after(() => {
  for (const dir of tmp) rmSync(dir, { recursive: true, force: true });
});

describe('compare: pixelmatch over pngjs', () => {
  it('has nothing to count in equal pictures', () => {
    assert.deepEqual(comparePixels(png(20, 20), png(20, 20)), { diffPixels: 0, ratio: 0, sameSize: true, diff: null });
  });
});

describe('comparePixels', () => {
  it('counts the pixels that differ, exactly', () => {
    const changed = png(100, 100, (x, y) => (x < 10 && y < 5 ? [0, 0, 0] : null));
    const result = comparePixels(changed, png(100, 100));
    assert.equal(result.diffPixels, 50);
    assert.equal(result.ratio, 50 / 10_000);
    assert.ok(result.diff.length > 0);
  });

  it('does not count a colour step under the threshold', () => {
    const near = png(50, 50, () => [243, 243, 243]);
    assert.equal(comparePixels(near, png(50, 50)).diffPixels, 0);
  });

  it('counts the padding of a picture of another size', () => {
    const dark = () => [10, 10, 10];
    const result = comparePixels(png(100, 110, dark), png(100, 100, dark));
    assert.equal(result.sameSize, false);
    assert.ok(result.diffPixels >= 900, `${result.diffPixels}`);
  });
});

describe('judge', () => {
  const base = { png: png(200, 100), aria: '- heading "A"\n- button "B"' };

  it('says same when nothing differs', () => {
    const verdict = judge({ shot: { ...base }, baseline: { ...base } });
    assert.equal(verdict.status, 'same');
    assert.equal(verdict.diffPixels, 0);
  });

  it('says changed for a few pixels, and for a changed snapshot alone', () => {
    const few = png(200, 100, (x, y) => (x < 3 && y < 3 ? [0, 0, 0] : null));
    assert.equal(judge({ shot: { png: few, aria: base.aria }, baseline: base }).status, 'changed');
    const label = judge({ shot: { png: base.png, aria: '- heading "A"\n- button "C"' }, baseline: base });
    assert.equal(label.status, 'changed');
    assert.equal(label.ariaChanged, true);
    assert.deepEqual(label.ariaDiff, ['  - heading "A"', '- - button "B"', '+ - button "C"']);
  });

  it('says changed a lot above the share of pixels, and for a page that moved in height', () => {
    const half = png(200, 100, (x) => (x < 100 ? [0, 0, 0] : null));
    const lot = judge({ shot: { png: half, aria: base.aria }, baseline: base });
    assert.equal(lot.status, 'changed a lot');
    assert.ok(lot.ratio > CHANGED_A_LOT);
    const taller = judge({ shot: { png: png(200, 130), aria: base.aria }, baseline: base });
    assert.equal(taller.status, 'changed a lot');
    assert.equal(taller.heightDelta, 30);
    // Under the height bar, with nothing else differing in the page: changed, not a lot.
    const slightly = judge({ shot: { png: png(200, 110), aria: base.aria }, baseline: base });
    assert.equal(slightly.heightDelta, 10);
  });

  it('says new with no baseline and missing with no shot', () => {
    assert.equal(judge({ shot: base, baseline: null }).status, 'new');
    assert.equal(judge({ shot: null, baseline: base }).status, 'missing');
    assert.throws(() => judge({ shot: null, baseline: null }));
  });
});

describe('diffText', () => {
  it('is empty for equal texts and keeps context around a change', () => {
    assert.deepEqual(diffText('a\nb', 'a\nb'), []);
    const out = diffText('1\n2\n3\n4\n5\n6\n7\n8\n9', '1\n2\n3\n4\nfive\n6\n7\n8\n9', { context: 1 });
    assert.deepEqual(out, ['  4', '- 5', '+ five', '  6']);
  });
});

describe('names and normalised snapshots', () => {
  it('makes a shot key from group, view, state and size', () => {
    assert.equal(
      shotKey({ group: 'Space pages', view: 'feed', state: 'Many items', size: 'phone' }),
      'space-pages/feed/many-items@phone',
    );
    assert.deepEqual(Object.keys(SIZES), ['desktop', 'phone', 'wide']);
    assert.deepEqual([SIZES.desktop.width, SIZES.desktop.height], [1280, 860]);
    assert.deepEqual([SIZES.phone.width, SIZES.phone.height], [390, 844]);
  });

  it('replaces what changes with nothing changed in the product', () => {
    const text = [
      '- link "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"',
      '- text: did:scid:coasys:1:abc123',
      '- link /url: http://127.0.0.1:41233/space/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG',
      '- text: 2 minutes ago, 10:04 AM, 2026-01-15T10:00:00.000Z',
      '- text: ad4m://obj/abcdefghijklmnopqrstuvwx 123e4567-e89b-12d3-a456-426614174000',
      '- heading "Studio" [level=1]',
    ].join('\n');
    const out = normalizeAria(text);
    assert.ok(!/did:key|did:scid|41233|Qm|minutes ago|10:04|2026-01|abcdefgh|123e4567/.test(out), out);
    assert.match(out, /heading "Studio" \[level=1\]/);
    assert.equal(normalizeAria(out), out);
  });
});

describe('Manifest', () => {
  it('writes the states, the groups and what the run cost', () => {
    const dir = scratch();
    const manifest = new Manifest({ dir, meta: { worldVersion: 'world-v1' } });
    manifest.record({ group: 'g', view: 'v', state: 's', size: 'desktop', status: 'new' });
    manifest.group('g', 1234, { states: 1 });
    manifest.cost.memory = { peakTreeMb: 1 };
    writeFileSync(join(dir, 'a.txt'), 'twelve bytes');
    const path = manifest.write();
    const read = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(read.worldVersion, 'world-v1');
    assert.equal(read.states, 1);
    assert.equal(read.groups.g.durationMs, 1234);
    assert.equal(read.cost.memory.peakTreeMb, 1);
    assert.equal(read.cost.artifactBytes, directorySize(dir, { except: ['manifest.json'] }));
    assert.ok(read.cost.artifactBytes > 0);
  });
});

describe('sampleMemory', () => {
  it('reads the resident memory of the process tree and of the host', async () => {
    const watch = sampleMemory({ intervalMs: 20 });
    await new Promise((done) => setTimeout(done, 80));
    const reading = watch.stop();
    if (existsSync('/proc/meminfo')) {
      assert.ok(reading.peakTreeMb > 10, JSON.stringify(reading));
      assert.ok(reading.peakHostUsedMb >= reading.startHostUsedMb);
      assert.ok(reading.samples >= 2);
    } else {
      // The documented fallback: no /proc, no measurement.
      assert.equal(reading.peakTreeMb, null);
      assert.equal(reading.peakHostUsedMb, null);
      assert.equal(reading.samples, 0);
    }
  });
});

const chrome = chromeCandidates().find((path) => existsSync(path)) ?? process.env.WE_CHROME;

describe('viewShot, in Chrome', { skip: chrome ? false : 'no Chrome found' }, () => {
  let browser;
  const page = async (html, size = 'desktop') => {
    browser ??= await launchBrowser();
    const spec = SIZES[size];
    const context = await browser.newContext({
      viewport: { width: spec.width, height: spec.height },
      deviceScaleFactor: 1,
      isMobile: spec.isMobile,
      hasTouch: spec.hasTouch,
      reducedMotion: 'reduce',
    });
    const tab = await context.newPage();
    await tab.setContent(html);
    return { tab, close: () => context.close() };
  };
  after(() => browser?.close());

  const document = (name) =>
    `<main><h1>Studio</h1><p id="who">${name}</p><button>Send</button></main><style>#who{background:#c33;color:#fff}</style>`;

  it('settles, writes the picture and the normalised snapshot, and says the size', async () => {
    const dir = scratch();
    const { tab, close } = await page(document('Alice'));
    const shot = await viewShot({ page: tab, dir, group: 'g', view: 'v', state: 's', size: 'desktop' });
    assert.equal(shot.key, 'g/v/s@desktop');
    assert.deepEqual([shot.width, shot.height], [1280, 860]);
    assert.deepEqual(pngSize(readFileSync(shot.file)), { width: 1280, height: 860 });
    assert.match(readFileSync(shot.ariaFile, 'utf8'), /heading "Studio"/);
    assert.equal(shot.retried, false);
    await close();
  });

  it('takes two shots of one page that are the same picture', async () => {
    const one = await page(document('Alice'));
    const two = await page(document('Alice'));
    const a = await viewShot({ page: one.tab, dir: scratch(), group: 'g', view: 'v', state: 's', size: 'desktop' });
    const b = await viewShot({ page: two.tab, dir: scratch(), group: 'g', view: 'v', state: 's', size: 'desktop' });
    assert.equal(comparePixels(readFileSync(a.file), readFileSync(b.file)).diffPixels, 0);
    await one.close();
    await two.close();
  });

  it('paints a mask over what changes, so a baseline holds still, and does not without it', async () => {
    const one = await page(document('Alice'));
    const two = await page(document('Bob, with a longer name'));
    const masked = (p) => [p.tab.locator('#who')];
    const a = await viewShot({
      page: one.tab,
      dir: scratch(),
      group: 'g',
      view: 'v',
      state: 's',
      size: 'desktop',
      masks: masked(one),
      maskNames: ['who'],
    });
    const b = await viewShot({
      page: two.tab,
      dir: scratch(),
      group: 'g',
      view: 'v',
      state: 's',
      size: 'desktop',
      masks: masked(two),
    });
    assert.deepEqual(a.maskNames, ['who']);
    // The two are the same picture only where the mask covers the one block: the block's size is the page's.
    const withMask = comparePixels(readFileSync(a.file), readFileSync(b.file));
    const c = await viewShot({ page: one.tab, dir: scratch(), group: 'g', view: 'v', state: 's', size: 'desktop' });
    const d = await viewShot({ page: two.tab, dir: scratch(), group: 'g', view: 'v', state: 's', size: 'desktop' });
    const without = comparePixels(readFileSync(c.file), readFileSync(d.file));
    assert.ok(without.diffPixels > withMask.diffPixels, `${without.diffPixels} without, ${withMask.diffPixels} with`);
    await one.close();
    await two.close();
  });

  it('gives a tall page at the phone size one more picture of all of it', async () => {
    const dir = scratch();
    const { tab, close } = await page(`<div style="height:3000px">tall</div>`, 'phone');
    const shot = await viewShot({ page: tab, dir, group: 'g', view: 'v', state: 'tall', size: 'phone' });
    assert.ok(shot.fullFile?.endsWith('tall@phone-full.png'));
    assert.ok(pngSize(readFileSync(shot.fullFile)).height >= 3000);
    await close();
  });

  it('says what kept moving when a page never holds still', async () => {
    const { tab, close } = await page(
      '<p id="n">0</p><script>let n=0;setInterval(()=>{document.getElementById("n").textContent=++n},20)</script>',
    );
    await assert.rejects(settle(tab, { timeout: 600, interval: 40 }), /kept changing/);
    await close();
  });

  it(
    'puts the deadline on the first waits too: fonts that never load do not hang it',
    { timeout: 15_000 },
    async () => {
      const { tab, close } = await page(document('Alice'));
      await tab.evaluate(() => Object.defineProperty(document.fonts, 'ready', { get: () => new Promise(() => {}) }));
      await assert.rejects(settle(tab, { timeout: 500, interval: 40 }), /settle/);
      await close();
    },
  );

  it('rejects a capture whose second stability check fails too', { timeout: 30_000 }, async () => {
    const { tab, close } = await page(document('Alice'));
    const take = tab.screenshot.bind(tab);
    // The page changes while every picture is taken, so the snapshot read after it never matches.
    tab.screenshot = async (...args) => {
      await tab.evaluate(() => {
        document.getElementById('who').textContent += 'x';
      });
      return take(...args);
    };
    await assert.rejects(
      viewShot({ page: tab, dir: scratch(), group: 'g', view: 'v', state: 's', size: 'desktop' }),
      /did not hold still/,
    );
    await close();
  });
});
