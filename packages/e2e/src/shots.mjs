/**
 * What a view suite needs to take a picture of a screen and to keep a record of the run: the sizes
 * (`SIZES`), the wait until a page holds still (`settle`), the shot with its accessibility snapshot
 * (`viewShot`), the text that snapshot is compared as (`normalizeAria`), the manifest of a run
 * (`Manifest`) and the numbers a run reports about itself (`sampleMemory`, `directorySize`).
 *
 * Checks and pictures are different things (`docs/testing/e2e.md`): a check passes or fails; a picture
 * is `same`, `changed` or `new` against a baseline (`compare.mjs`), and never fails a run by itself.
 *
 * A shot is `<dir>/shots/<group>/<view>/<state>@<size>.png`, and beside it `<state>@<size>.aria.txt`.
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { sleep } from './waits.mjs';

/**
 * The sizes a view is drawn at. `desktop` is the default window of `device()`; `phone` is a 390 by 844
 * phone with touch and mobile emulation (the layout code treats less than 900 pixels as narrow);
 * `wide` is for the call and canvas views that need more room. A scale factor of 1 for all of them.
 */
export const SIZES = {
  desktop: { width: 1280, height: 860, isMobile: false, hasTouch: false },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true },
  wide: { width: 1760, height: 860, isMobile: false, hasTouch: false },
};

/** The file name stem of a state at a size: `<state>@<size>`. */
export const shotName = (state, size) => `${state}@${size}`;

/** A name fit for a path segment: lower case, runs of anything else as one `-`. */
const segment = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The path of a shot, relative to a run's (or a baseline's) directory, without its extension. */
export function shotKey({ group, view, state, size }) {
  return `${segment(group)}/${segment(view)}/${segment(state)}@${segment(size)}`;
}

/**
 * The text of a page's accessibility snapshot as it is compared: what changes from run to run with
 * nothing in the product changed is replaced by a token. Never what a person reads.
 *
 * - a DID (`did:key:z…`, `did:scid:…`): the signed-in person's own is random in every run.
 * - a space's address (`neighbourhood://…`, a bare `Qm…` hash), an object id (`ad4m://obj/…`), a UUID.
 * - a port on 127.0.0.1: the executor and the served app take free ports.
 * - a clock time (`10:04`, `10:04:11 AM`) and a relative time (`2 minutes ago`).
 */
export function normalizeAria(text) {
  return String(text)
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, '<iso>')
    .replace(/did:[a-z0-9]+:[A-Za-z0-9._:%-]+/g, '<did>')
    .replace(/neighbourhood:\/\/[A-Za-z0-9_-]+/g, 'neighbourhood://<addr>')
    .replace(/\bQm[1-9A-HJ-NP-Za-km-z]{40,}\b/g, '<addr>')
    .replace(/ad4m:\/\/obj\/[a-z0-9]+/g, 'ad4m://obj/<id>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/(127\.0\.0\.1|localhost):\d+/g, '$1:<port>')
    .replace(/\b\d+ (?:seconds?|minutes?|hours?|days?|weeks?|months?|years?) ago\b/g, '<ago>')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?\b/gi, '<time>');
}

/** The page's accessibility snapshot, as text. */
export async function ariaText(page) {
  return page.locator('body').ariaSnapshot({ timeout: 15_000 });
}

/**
 * Waits until a page holds still: its fonts are loaded, two animation frames have gone by, and its
 * accessibility snapshot has read the same twice in a row. Resolves with the stable (raw) snapshot.
 * Throws, saying what still moved, when the page does not hold still within `timeout`.
 */
export async function settle(page, { timeout = 20_000, interval = 150 } = {}) {
  const deadline = Date.now() + timeout;
  // One deadline for the fonts and the frames too: `evaluate` has none of its own.
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`settle: the page kept changing for ${timeout} ms`)), timeout);
  });
  try {
    await Promise.race([page.evaluate(() => document.fonts.ready.then(() => undefined)), expired]);
    await Promise.race([
      page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))),
      expired,
    ]);
  } finally {
    clearTimeout(timer);
  }
  let last = await ariaText(page);
  let equal = 0;
  while (equal < 2) {
    if (Date.now() > deadline) throw new Error(`settle: the page kept changing for ${timeout} ms`);
    await sleep(interval);
    const now = await ariaText(page);
    if (now === last) equal += 1;
    else {
      equal = 0;
      last = now;
    }
  }
  return last;
}

/** Scrolls the document and every scroll container on the page back to the top, as a shot starts. */
export function scrollToTop(page) {
  return page.evaluate(() => {
    window.scrollTo(0, 0);
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.scrollTop > 0) el.scrollTop = 0;
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
  });
}

/**
 * One state at one size: the page held still, a screenshot, and its accessibility snapshot, written
 * under `dir`. Resolves with `{ key, file, ariaFile, aria, rawAria, width, height, bytes, retried,
 * fullFile }`.
 *
 * - `masks` — locators painted over in the picture (`page.screenshot({ mask })`), and so in a baseline
 *   taken the same way. `maskNames` is what the report says they were.
 * - `style` — CSS applied for the picture only (`page.screenshot({ style })`), for what a mask cannot hide: a
 *   mask paints over an element where it is, so an element whose width follows a time's digits still moves
 *   what is beside it.
 * - A shot is taken again once when the page's snapshot changed while it was taken; when it changed again,
 *   `viewShot` throws (the picture and the text would not belong together).
 * - `settle` has one deadline, for the fonts and frames as well as the snapshot polling.
 * - At the phone size, a page whose document is taller than the window also gets `<state>@phone-full.png`.
 */
export async function viewShot({ page, dir, group, view, state, size, masks = [], maskNames, settleOptions, style }) {
  const key = shotKey({ group, view, state, size });
  const file = join(dir, 'shots', `${key}.png`);
  const ariaFile = join(dir, 'shots', `${key}.aria.txt`);
  mkdirSync(dirname(file), { recursive: true });

  let retried = false;
  let rawAria;
  let png;
  let stable = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    rawAria = await settle(page, settleOptions);
    await scrollToTop(page);
    png = await page.screenshot({ animations: 'disabled', caret: 'hide', mask: masks, fullPage: false, style });
    const after = await ariaText(page);
    if (after === rawAria) {
      stable = true;
      break;
    }
    retried = true;
  }
  if (!stable)
    throw new Error(`viewShot: ${key} did not hold still: its snapshot changed while both pictures were taken`);
  writeFileSync(file, png);
  const aria = normalizeAria(rawAria);
  writeFileSync(ariaFile, `${aria}\n`);

  let fullFile = null;
  if (size === 'phone') {
    const tall = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
    if (tall) {
      fullFile = join(dir, 'shots', `${key.replace(/@phone$/, '@phone-full')}.png`);
      writeFileSync(
        fullFile,
        await page.screenshot({ animations: 'disabled', caret: 'hide', mask: masks, fullPage: true, style }),
      );
    }
  }
  const { width, height } = pngSize(png);
  return {
    key,
    file,
    ariaFile,
    aria,
    rawAria,
    width,
    height,
    bytes: png.length,
    retried,
    fullFile,
    maskNames: maskNames ?? [],
  };
}

/** The width and height of a PNG, read from its header. Throws when the buffer is not a PNG. */
export function pngSize(buffer) {
  const magic = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buffer.length < 24 || !magic.every((byte, i) => buffer[i] === byte)) throw new Error('not a PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** The bytes of every file under `dir`, recursively, but for the files named in `except`. 0 for a directory that is not there. */
export function directorySize(dir, { except = [] } = {}) {
  let total = 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += directorySize(path, { except });
    else if (entry.isFile() && !except.includes(entry.name)) total += statSync(path).size;
  }
  return total;
}

/**
 * The record of one run, written as `manifest.json`: for every state at every size its view, component,
 * checks, shot status and diff ratio, masks, duration and retries; the duration of each group; and what
 * the run is about (world version, the WE and executor commits, Chrome) and what it cost (the number of
 * states, the size of the artifacts, the memory peak).
 */
export class Manifest {
  constructor({ dir, meta = {} }) {
    this.dir = dir;
    this.meta = meta;
    this.entries = [];
    this.groups = {};
    this.cost = {};
    this.startedAt = new Date().toISOString();
    this.startedMs = Date.now();
  }

  /** One state at one size. */
  record(entry) {
    this.entries.push(entry);
    return entry;
  }

  /** How long a group took, in milliseconds, and how many states it held. */
  group(name, durationMs, extra = {}) {
    this.groups[name] = { durationMs, ...extra };
  }

  /** The manifest as it is written. */
  toJSON() {
    return {
      ...this.meta,
      startedAt: this.startedAt,
      durationMs: Date.now() - this.startedMs,
      states: this.entries.length,
      groups: this.groups,
      cost: this.cost,
      entries: this.entries,
    };
  }

  /**
   * Writes `manifest.json` into the run's directory. `cost.artifactBytes` is the size of everything else in
   * it: the manifest cannot hold its own size.
   */
  write() {
    mkdirSync(this.dir, { recursive: true });
    this.cost.artifactBytes = directorySize(this.dir, { except: ['manifest.json'] });
    const path = join(this.dir, 'manifest.json');
    writeFileSync(path, `${JSON.stringify(this, null, 2)}\n`);
    return path;
  }
}

/** The pids that descend from `root` (itself included), read from `/proc`. Linux only. */
function descendants(root) {
  const parentOf = new Map();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      // `pid (comm) state ppid …`: comm may hold spaces and parentheses, so read after the last ')'.
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      parentOf.set(Number(name), Number(rest[1]));
    } catch {
      // The process ended between the listing and the read.
    }
  }
  const found = new Set([root]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, parent] of parentOf) {
      if (!found.has(pid) && found.has(parent)) {
        found.add(pid);
        grew = true;
      }
    }
  }
  return [...found];
}

/** The resident memory of `pids`, in MiB. */
function residentMb(pids) {
  let pages = 0;
  for (const pid of pids) {
    try {
      pages += Number(readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]);
    } catch {
      // Gone.
    }
  }
  return (pages * 4096) / 1024 / 1024;
}

/** `MemTotal - MemAvailable` of the whole host, in MiB. */
function hostUsedMb() {
  const info = readFileSync('/proc/meminfo', 'utf8');
  const kb = (name) => Number(new RegExp(`^${name}:\\s+(\\d+) kB`, 'm').exec(info)?.[1] ?? Number.NaN);
  return (kb('MemTotal') - kb('MemAvailable')) / 1024;
}

/** The control group's own peak (`memory.peak`, cgroup v2) in MiB, when this process may read it. */
function cgroupPeakMb() {
  try {
    const group = /^0::(.*)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'))?.[1];
    if (!group) return null;
    return Number(readFileSync(`/sys/fs/cgroup${group}/memory.peak`, 'utf8')) / 1024 / 1024;
  } catch {
    return null;
  }
}

/**
 * Watches the memory of a process and everything it started (the executors, Chrome), every
 * `intervalMs`. `stop()` resolves with `{ peakTreeMb, peakHostUsedMb, startHostUsedMb, cgroupPeakMb,
 * samples }`: the largest resident total of the tree, the largest memory in use on the whole host, the
 * host's use when the watch began, and the cgroup's own `memory.peak` when it can be read (it counts
 * page cache, so it reads higher). On a system with no `/proc` it resolves with nulls.
 */
export function sampleMemory({ pid = process.pid, intervalMs = 2_000 } = {}) {
  const result = { peakTreeMb: null, peakHostUsedMb: null, startHostUsedMb: null, cgroupPeakMb: null, samples: 0 };
  const take = () => {
    try {
      const tree = residentMb(descendants(pid));
      const host = hostUsedMb();
      result.peakTreeMb = Math.max(result.peakTreeMb ?? 0, tree);
      result.peakHostUsedMb = Math.max(result.peakHostUsedMb ?? 0, host);
      result.startHostUsedMb ??= host;
      result.samples += 1;
    } catch {
      // No /proc here: the numbers stay null.
    }
  };
  take();
  const timer = setInterval(take, intervalMs);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
      take();
      result.cgroupPeakMb = cgroupPeakMb();
      return result;
    },
  };
}
