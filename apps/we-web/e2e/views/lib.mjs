/**
 * What the view runner (`all.e2e.mjs`) does that needs no browser, so it can be tested alone: reading
 * its settings, finding the group files, the retry, the console and overflow checks, the lists of what is
 * allowed and what is set aside, and the baseline folder.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The sizes a state is shot at when it names none. */
export const DEFAULT_SIZES = ['desktop', 'phone'];

/** Every size a state may name. */
export const KNOWN_SIZES = ['desktop', 'phone', 'wide'];

/** A comma-separated setting as a list; null for a setting that is not there or is empty. */
export function csv(value) {
  const list = String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : null;
}

/**
 * The runner's settings, from the environment (`WE_VIEWS_*`):
 *
 * - `GROUPS` — which groups to run (a comma-separated list of names); all when not set.
 * - `SIZES` — which sizes (`desktop,phone`); a state's own sizes are cut down to these.
 * - `BASELINES` — the folder holding the accepted shots, one folder per world version
 *   (`~/.cache/we/view-baselines` when not set).
 * - `UPDATE` — `1` writes this run's shots into the baselines.
 * - `PROMOTE` — a run's artifacts folder to copy into the baselines, with nothing else run.
 * - `FORCE` — `1` runs the states `quarantine.json` sets aside.
 * - `DEADLINE_MIN` — minutes the whole run may take; 0 is no limit (default 90).
 * - `WORKERS` — read for the record: groups run one after the other, in one world, in this version.
 */
export function readConfig(env = process.env) {
  const sizes = csv(env.WE_VIEWS_SIZES) ?? DEFAULT_SIZES;
  for (const size of sizes) {
    if (!KNOWN_SIZES.includes(size))
      throw new Error(`WE_VIEWS_SIZES: no size "${size}"; sizes are ${KNOWN_SIZES.join(', ')}`);
  }
  const deadline = env.WE_VIEWS_DEADLINE_MIN === undefined ? 90 : Number(env.WE_VIEWS_DEADLINE_MIN);
  if (!Number.isFinite(deadline) || deadline < 0)
    throw new Error('WE_VIEWS_DEADLINE_MIN must be a number of minutes, 0 or more');
  return {
    groups: csv(env.WE_VIEWS_GROUPS),
    sizes,
    baselines: env.WE_VIEWS_BASELINES || join(homedir(), '.cache', 'we', 'view-baselines'),
    update: env.WE_VIEWS_UPDATE === '1',
    promote: env.WE_VIEWS_PROMOTE || null,
    force: env.WE_VIEWS_FORCE === '1',
    deadlineMin: deadline,
    workers: 1,
  };
}

/** The checks of a group file, as far as the runner can tell before it opens anything. Throws with the file's name. */
export function validateGroup(entry, file) {
  const fail = (what) => {
    throw new Error(`${file}: ${what}`);
  };
  if (!entry || typeof entry !== 'object') fail('the default export must be { group, views }');
  if (typeof entry.group !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(entry.group))
    fail('`group` must be a lowercase id');
  if (!Array.isArray(entry.views) || entry.views.length === 0) fail('`views` must be a list with one view or more');
  if (entry.needs !== undefined) {
    const known = ['quiet', 'studio', 'crowded', 'closed'];
    if (!Array.isArray(entry.needs) || entry.needs.some((n) => !known.includes(n))) {
      fail(`\`needs\` lists the seeded spaces the group opens (${known.join(', ')})`);
    }
  }
  const seen = new Set();
  for (const view of entry.views) {
    if (typeof view.view !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(view.view))
      fail('each view needs a lowercase `view` id');
    if (typeof view.component !== 'string' || !view.component)
      fail(`view ${view.view}: \`component\` names the real component`);
    if (!Array.isArray(view.states) || view.states.length === 0) fail(`view ${view.view}: \`states\` must be a list`);
    for (const state of view.states) {
      const id = `${view.view}/${state.state}`;
      if (typeof state.state !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(state.state))
        fail(`view ${view.view}: each state needs a lowercase \`state\` id`);
      if (seen.has(id)) fail(`${id} is declared twice`);
      seen.add(id);
      if (typeof state.as !== 'string') fail(`${id}: \`as\` names a person (alice, bob, cleo, dee)`);
      if (typeof state.open !== 'function') fail(`${id}: \`open\` must be a function`);
      if (typeof state.checks !== 'function')
        fail(`${id}: \`checks\` must be a function: a state needs a check that is not "the page rendered"`);
      for (const size of state.sizes ?? DEFAULT_SIZES) {
        if (!KNOWN_SIZES.includes(size)) fail(`${id}: no size "${size}"`);
      }
    }
  }
  return entry;
}

/**
 * The groups found in `dir` as `*.view.mjs`, in name order, each validated. `only` (a list of group
 * names) keeps those; a name that no file makes is an error, so a mistyped `--groups` does not run nothing.
 */
export async function discoverGroups(dir, only = null) {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.view.mjs'))
    .sort();
  const found = [];
  for (const name of files) {
    const path = join(dir, name);
    const entry = validateGroup((await import(pathToFileURL(path).href)).default, name);
    if (entry.group !== name.replace(/\.view\.mjs$/, '')) {
      throw new Error(
        `${name}: \`group\` is "${entry.group}"; the file must be named for it (${entry.group}.view.mjs)`,
      );
    }
    found.push(entry);
  }
  const names = found.map((g) => g.group);
  if (new Set(names).size !== names.length) throw new Error(`two group files name the same group: ${names}`);
  if (!only) return found;
  const missing = only.filter((g) => !names.includes(g));
  if (missing.length) throw new Error(`no group ${missing.join(', ')}; the groups are ${names.join(', ') || 'none'}`);
  return found.filter((g) => only.includes(g.group));
}

/**
 * Runs `fn` and, when it throws, once more. Resolves with `{ value, retries, firstError }`: `retries` is 0
 * or 1, and `firstError` the error of the first attempt when there was one. `before(error)` runs between
 * the attempts (to keep what the first one left). When both fail, the second attempt's error is thrown, with
 * the first as its `firstError`: the second is the one that matters, it is what is left after a fresh start.
 */
export async function retryOnce(fn, { before } = {}) {
  try {
    return { value: await fn(0), retries: 0, firstError: null };
  } catch (firstError) {
    await before?.(firstError);
    try {
      return { value: await fn(1), retries: 1, firstError };
    } catch (error) {
      if (error && typeof error === 'object' && !('firstError' in error)) error.firstError = firstError;
      throw error;
    }
  }
}

/** Reads a JSON list from `path`; an empty list when the file is not there. */
export function readList(path) {
  if (!existsSync(path)) return [];
  const list = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${path} must hold a JSON list`);
  return list;
}

/** `allowlist.json`: each entry says what console text is allowed (`match`), why (`reason`) and whose it is (`owner`). */
export function validateAllowlist(list) {
  for (const entry of list) {
    for (const field of ['match', 'reason', 'owner']) {
      if (typeof entry?.[field] !== 'string' || !entry[field].trim()) {
        throw new Error(`allowlist.json: every entry needs "${field}" (found ${JSON.stringify(entry)})`);
      }
    }
  }
  return list;
}

/** `quarantine.json`: each entry sets a state aside (`key`: `group/view/state`, optionally `@size`) for a `reason`, with an `owner`. */
export function validateQuarantine(list) {
  for (const entry of list) {
    for (const field of ['key', 'reason', 'owner']) {
      if (typeof entry?.[field] !== 'string' || !entry[field].trim()) {
        throw new Error(`quarantine.json: every entry needs "${field}" (found ${JSON.stringify(entry)})`);
      }
    }
  }
  return list;
}

/** The quarantine entry that sets `key` (`group/view/state`) at `size` aside, or null. */
export function quarantined(list, key, size) {
  return list.find((e) => e.key === key || e.key === `${key}@${size}`) ?? null;
}

/** Whether `text` is allowed by an entry: its `match` is a substring, or a `/regex/` between slashes. */
function allows(entry, text) {
  const m = /^\/(.*)\/([a-z]*)$/.exec(entry.match);
  return m ? new RegExp(m[1], m[2]).test(text) : text.includes(entry.match);
}

/**
 * The console errors and page errors among a device's log lines (`device().logs`: `[tag] error: text` and
 * `[tag] pageerror: text`) that no allowlist entry covers. `from` skips the lines before it, which an
 * earlier state of the same device wrote.
 */
export function unallowedErrors(logs, allowlist, from = 0) {
  return logs
    .slice(from)
    .filter((line) => /^\[[^\]]*\] (error|pageerror):/.test(line))
    .filter((line) => !allowlist.some((entry) => allows(entry, line)));
}

/** The page errors among the log lines from `from`: these are never allowed. */
export function pageErrors(logs, from = 0) {
  return logs.slice(from).filter((line) => /^\[[^\]]*\] pageerror:/.test(line));
}

/**
 * The common phone checks, read from the page: the document is no wider than the window, and nothing
 * drawn sticks out past the window's right edge unless an ancestor scrolls or clips it. Resolves with the
 * list of problems (empty when none).
 */
export async function overflowProblems(page) {
  return page.evaluate(() => {
    const problems = [];
    const width = window.innerWidth;
    const doc = document.documentElement;
    if (doc.scrollWidth > width) problems.push(`the document is ${doc.scrollWidth}px wide in a ${width}px window`);
    const clipped = (el) => {
      for (let p = el.parentElement ?? el.getRootNode()?.host; p; p = p.parentElement ?? p.getRootNode()?.host) {
        const { overflowX } = getComputedStyle(p);
        if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden' || overflowX === 'clip')
          return true;
      }
      return false;
    };
    const wide = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) walk(el.shadowRoot);
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || box.right <= width + 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || style.position === 'fixed') continue;
        if (!clipped(el)) wide.push(`${el.localName}${el.id ? `#${el.id}` : ''} ends at ${Math.round(box.right)}px`);
      }
    };
    walk(document);
    // The outermost only: a wide box makes everything inside it wide.
    for (const line of wide.slice(0, 5)) problems.push(`wider than the window: ${line}`);
    return problems;
  });
}

/** Where a shot's baseline is: `<root>/<world version>/<group>/<view>/<state>@<size>.png`. */
export function baselineFile(root, version, key, extension = 'png') {
  return join(root, version, `${key}.${extension}`);
}

/** The baseline of `key` as `{ png, aria }`, or null when there is none. */
export function readBaseline(root, version, key) {
  const png = baselineFile(root, version, key);
  if (!existsSync(png)) return null;
  const ariaFile = baselineFile(root, version, key, 'aria.txt');
  const aria = existsSync(ariaFile) ? readFileSync(ariaFile, 'utf8').replace(/\n$/, '') : '';
  return { png: readFileSync(png), aria };
}

/** Writes a shot (a `viewShot` result) as the baseline of its key. */
export function writeBaseline(root, version, shot) {
  const png = baselineFile(root, version, shot.key);
  mkdirSync(dirname(png), { recursive: true });
  publishPair([
    { from: shot.file, to: png },
    { content: `${shot.aria}\n`, to: baselineFile(root, version, shot.key, 'aria.txt') },
  ]);
}

/**
 * Puts the files of one baseline (a picture and its text) in place together: each is written beside its
 * target first, and only then renamed over it, so a failed write leaves the old pair, not a mixed one.
 * A file is `{ to, from }` (a copy) or `{ to, content }`.
 */
function publishPair(files) {
  const staged = files.map((f) => ({ ...f, temp: `${f.to}.tmp-${process.pid}` }));
  try {
    for (const f of staged) {
      if (f.from) copyFileSync(f.from, f.temp);
      else writeFileSync(f.temp, f.content);
    }
  } catch (error) {
    for (const f of staged) rmSync(f.temp, { force: true });
    throw error;
  }
  for (const f of staged) renameSync(f.temp, f.to);
}

/**
 * Copies a run's shots into the baselines: from `<from>/shots/<group>/…` to
 * `<root>/<world version>/<group>/…`. The run's `manifest.json` must name `version`: a run of another
 * world is no baseline for this one. `groups` limits it to those groups. Only the states the
 * run's manifest records as passed are copied, a picture with its text as one pair; the whole selection is
 * checked before the first file is copied. Resolves with the files copied.
 */
export function promoteRun({ from, root, version, groups = null }) {
  const manifestFile = join(from, 'manifest.json');
  if (!existsSync(manifestFile)) throw new Error(`${from} has no manifest.json: it is not the artifacts of a view run`);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  if (manifest.worldVersion !== version) {
    throw new Error(`${from} is a run of ${manifest.worldVersion}, and the baselines being written are for ${version}`);
  }
  const shots = join(from, 'shots');
  if (!existsSync(shots) || !statSync(shots).isDirectory()) throw new Error(`${from} has no shots`);
  // Only the states this run records as passed (`pass`, or `flaky` that passed on the second go): a file
  // left in the folder by a failed state or by an older run is no baseline.
  const keys = (manifest.entries ?? [])
    .filter((e) => (e.status === 'pass' || e.status === 'flaky') && (!groups || groups.includes(e.key.split('/')[0])))
    .map((e) => e.key);
  if (groups) {
    const none = groups.filter((g) => !keys.some((k) => k.startsWith(`${g}/`)));
    if (none.length) throw new Error(`${from} holds no shots of ${none.join(', ')}`);
  }
  // Everything is checked before the first file is copied.
  for (const key of keys) {
    for (const extension of ['png', 'aria.txt']) {
      if (!existsSync(join(shots, `${key}.${extension}`))) throw new Error(`${from} has no ${key}.${extension}`);
    }
  }
  const copied = [];
  for (const key of keys) {
    const target = join(root, version, `${key}.png`);
    mkdirSync(dirname(target), { recursive: true });
    publishPair([
      { from: join(shots, `${key}.png`), to: target },
      { from: join(shots, `${key}.aria.txt`), to: join(root, version, `${key}.aria.txt`) },
    ]);
    copied.push(`${key}.png`, `${key}.aria.txt`);
  }
  return copied;
}

/** The sizes a state is shot at: its own when it names some, else the configured ones; always cut down to the configured ones. */
export function sizesFor(state, configured) {
  return (state.sizes ?? configured).filter((s) => configured.includes(s));
}

/**
 * The failed entries for a run whose setup (the world, the seeding) failed: one per state and size the run
 * was to shoot, so the reports show the run failed and what it did not reach.
 */
export function setupFailureEntries({ groups, sizes, error, worldVersion }) {
  const failure = `setup failed: ${String(error?.stack ?? error)}`;
  const entries = [];
  for (const g of groups) {
    for (const view of g.views) {
      for (const state of view.states) {
        for (const size of sizesFor(state, sizes)) {
          entries.push({
            key: `${g.group}/${view.view}/${state.state}@${size}`,
            group: g.group,
            view: view.view,
            component: view.component,
            state: state.state,
            size,
            as: state.as,
            masks: state.masks ?? [],
            worldVersion,
            status: 'fail',
            failure,
            shot: null,
            durationMs: 0,
            retries: 0,
          });
        }
      }
    }
  }
  return entries;
}
