/**
 * The view suite: every state of every view, shot at each size on a real executor, against a world that
 * is the same each time (`world.mjs`).
 *
 * One file per group of views (`groups/<group>.view.mjs`, found by name: a new group edits no list here).
 * Each state is a `node:test` case per size. A case opens the state as the person it names, waits for
 * `ready`, runs the common checks and the state's own, then takes the picture and compares it with the
 * baseline. A check that fails fails the case (after one retry from a fresh page, which marks it `flaky`
 * when the second go passes); a picture that changed never does.
 *
 * Settings are `WE_VIEWS_*` (`readConfig` in `lib.mjs`); `pnpm e2e views` sets them from its flags. The run
 * ends with `manifest.json`, `report.html`, `summary.md`, `junit.xml` and `metrics.json` in the artifacts.
 *
 * Groups run one after the other in one world: `WE_VIEWS_WORKERS` is read for the record and the run is one
 * worker (the memory of one world is measured in the manifest, which is what a second worker would be set from).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Manifest, captureFailure, device, judge, sampleMemory, viewShot } from '@we/e2e';

import { executorBinary } from '@we/e2e/env';

import {
  discoverGroups,
  overflowProblems,
  pageErrors,
  promoteRun,
  quarantined,
  readBaseline,
  readConfig,
  readList,
  retryOnce,
  setupFailureEntries,
  sizesFor,
  unallowedErrors,
  validateAllowlist,
  validateQuarantine,
  writeBaseline,
} from './lib.mjs';
import { maskLocators, SHOT_STYLE } from './masks.mjs';
import { writeReport } from './report.mjs';
import { WORLD_VERSION } from './world-version.mjs';

// The world is loaded in `defineSuite` alone: promoting a run needs no backend package built.
let CLOCK;

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..', '..');
const config = readConfig();

// Promoting a run's shots into the baselines needs no world: it copies files and ends.
if (config.promote) {
  const copied = promoteRun({
    from: config.promote,
    root: config.baselines,
    version: WORLD_VERSION,
    groups: config.groups,
  });
  console.log(
    `views: promoted ${copied.length} files from ${config.promote} into ${config.baselines}/${WORLD_VERSION}`,
  );
} else {
  await defineSuite();
}

async function defineSuite() {
  const { createWorldContext } = await import('../steps/world.mjs');
  const world_ = await import('./world.mjs');
  const { NOT_YET, seedWorld } = world_;
  CLOCK = world_.CLOCK;
  const groups = await discoverGroups(join(HERE, 'groups'), config.groups);
  const allowlist = validateAllowlist(readList(join(HERE, 'allowlist.json')));
  const quarantine = validateQuarantine(readList(join(HERE, 'quarantine.json')));
  const ctx = createWorldContext({
    prefix: 'WE_VIEWS',
    name: 'we-views',
    wav: join(HERE, '..', 'coasys-spaces', 'fixtures', 'call.wav'),
  });
  const { ARTIFACTS } = ctx;
  const git = (...args) => {
    try {
      return execFileSync('git', ['-C', REPO, ...args], { encoding: 'utf8' }).trim();
    } catch {
      return 'unknown';
    }
  };
  const manifest = new Manifest({
    dir: ARTIFACTS,
    meta: {
      suite: 'we-views',
      worldVersion: WORLD_VERSION,
      clock: CLOCK,
      weSha: git('rev-parse', 'HEAD'),
      notCovered: NOT_YET,
      settings: { ...config, baselines: undefined, workers: 1 },
    },
  });
  let world = null;
  let seeded = null;
  let memory = null;
  const groupTimes = new Map();

  describe('views', { timeout: config.deadlineMin ? config.deadlineMin * 60_000 : undefined }, () => {
    before(
      async () => {
        memory = sampleMemory();
        try {
          world = await ctx.world();
          manifest.meta.executorSha = executorSha();
          manifest.meta.chrome = world.browser.version();
          const seeding = performance.now();
          // The whole world, whichever groups run: the spaces a shell lists (and so its picture and its text)
          // are part of every view, so a world with fewer spaces would never match the baselines of the full one.
          seeded = await seedWorld(world, { log: (line) => console.log(`views: ${line}`) });
          for (const g of groups) {
            const missing = (g.needs ?? []).filter((name) => !seeded.spaces?.[name]);
            if (missing.length)
              throw new Error(`group ${g.group} needs ${missing.join(', ')}, which the world did not seed`);
          }
          manifest.cost.seedMs = Math.round(performance.now() - seeding);
          manifest.cost.seedParts = seeded.timings;
          const only = (config.groups ?? []).length ? ` for ${config.groups.join(', ')}` : '';
          console.log(`views: world ${WORLD_VERSION} seeded in ${Math.round(manifest.cost.seedMs / 1000)} s${only}`);
        } catch (error) {
          // The states never ran: the reports must say the run failed, not hold no state at all.
          for (const entry of setupFailureEntries({
            groups,
            sizes: config.sizes,
            error,
            worldVersion: WORLD_VERSION,
          }))
            manifest.record(entry);
          throw error;
        }
      },
      { timeout: ctx.WORLD + 3_600_000 },
    );

    for (const group of groups) {
      describe(group.group, () => {
        /** Devices a group holds: one per person and size, so a state's storage is the person's, not the run's. */
        const devices = new Map();
        before(() => groupTimes.set(group.group, { started: performance.now(), states: 0 }));

        const deviceFor = async (as, size, fresh) => {
          const id = `${as}@${size}`;
          if (!fresh && devices.has(id)) return devices.get(id);
          const person = seeded.people[as];
          if (!person)
            throw new Error(
              `${group.group}: no person "${as}"; the people are ${Object.keys(seeded.people).join(', ')}`,
            );
          const made = await device(world.browser, world.executor, person.account, {
            name: person.name,
            size,
            clock: CLOCK,
            session: person.account !== null,
          });
          if (!fresh) devices.set(id, made);
          return made;
        };

        after(async () => {
          for (const made of devices.values()) await made.close().catch(() => {});
          devices.clear();
          const time = groupTimes.get(group.group);
          manifest.group(group.group, Math.round(performance.now() - time.started), { states: time.states });
        });

        for (const view of group.views) {
          for (const state of view.states) {
            const sizes = sizesFor(state, config.sizes);
            for (const size of sizes) {
              const key = `${group.group}/${view.view}/${state.state}`;
              const full = `${key}@${size}`;
              it(`${full}`, { timeout: 600_000 }, async (t) => {
                groupTimes.get(group.group).states += 1;
                const base = {
                  key: full,
                  group: group.group,
                  view: view.view,
                  component: view.component,
                  state: state.state,
                  size,
                  as: state.as,
                  masks: state.masks ?? [],
                  worldVersion: WORLD_VERSION,
                };
                const aside = quarantined(quarantine, key, size);
                if (aside && !config.force) {
                  manifest.record({
                    ...base,
                    status: 'quarantined',
                    quarantine: `${aside.reason} (${aside.owner})`,
                    shot: null,
                    durationMs: 0,
                    retries: 0,
                  });
                  t.skip(`quarantined: ${aside.reason}`);
                  return;
                }
                const started = performance.now();
                const attempt = async (n) => {
                  const dev = await deviceFor(state.as, size, state.isolated);
                  const page = await dev.tab(`${full}#${n}`);
                  const from = dev.logs.length;
                  try {
                    const ctxWorld = stateWorld({ world, seeded, page, size });
                    const target = await state.open({ page, world: ctxWorld });
                    if (typeof target === 'string') await page.goto(`${world.app.url}${target}`);
                    const ready = state.ready ? await state.ready(page, ctxWorld) : null;
                    if (ready && typeof ready.first === 'function') await ready.first().waitFor({ timeout: 60_000 });
                    await commonChecks({ page, size, dev, from, allowlist });
                    await state.checks({ page, expect: assert, world: ctxWorld });
                    const names = state.masks ?? [];
                    const shot = await viewShot({
                      page,
                      dir: ARTIFACTS,
                      group: group.group,
                      view: view.view,
                      state: state.state,
                      size,
                      masks: maskLocators(page, names),
                      maskNames: names,
                      style: SHOT_STYLE,
                    });
                    // A page error or console error that came while the picture was taken is the state's too.
                    await commonChecks({ page, size, dev, from, allowlist, layout: false });
                    return shot;
                  } catch (error) {
                    await captureFailure({
                      dir: ARTIFACTS,
                      name: `${group.group}-${view.view}-${state.state}-${size}-try${n}`,
                      pages: [{ label: 'page', page }],
                      executor: ctx.started.executor,
                    }).catch(() => {});
                    throw error;
                  } finally {
                    await page.close().catch(() => {});
                    if (state.isolated) await dev.close().catch(() => {});
                  }
                };
                let result;
                let verdict;
                try {
                  result = await retryOnce(attempt);
                  // Comparing and writing the baseline are part of the state: their errors fail it and are recorded.
                  verdict = judgeShot({ shot: result.value, full, baselines: config.baselines, dir: ARTIFACTS });
                  if (config.update) writeBaseline(config.baselines, WORLD_VERSION, result.value);
                } catch (error) {
                  let baseline = null;
                  try {
                    baseline = readBaseline(config.baselines, WORLD_VERSION, full);
                  } catch {
                    // A baseline that cannot be read must not stop the failure from being recorded.
                  }
                  manifest.record({
                    ...base,
                    status: 'fail',
                    failure: String(error?.stack ?? error),
                    firstFailure: error?.firstError ? String(error.firstError?.message ?? error.firstError) : null,
                    shot: baseline ? 'missing' : null,
                    durationMs: Math.round(performance.now() - started),
                    retries: result ? result.retries : 1,
                  });
                  throw error;
                }
                const { value: shot, retries } = result;
                manifest.record({
                  ...base,
                  status: retries ? 'flaky' : 'pass',
                  firstFailure: retries ? String(result.firstError?.message ?? result.firstError) : null,
                  shot: verdict.status,
                  diffPixels: verdict.diffPixels,
                  ratio: verdict.ratio,
                  heightDelta: verdict.heightDelta,
                  ariaChanged: verdict.ariaChanged,
                  retakes: shot.retried ? 1 : 0,
                  size_px: { width: shot.width, height: shot.height },
                  bytes: shot.bytes,
                  files: verdict.files,
                  durationMs: Math.round(performance.now() - started),
                  retries,
                });
              });
            }
          }
        }
      });
    }

    after(() => {
      // States a baseline has and this run did not shoot (a state that was removed), for the groups and sizes run.
      for (const key of missingBaselines({
        baselines: config.baselines,
        entries: manifest.entries,
        groups,
        sizes: config.sizes,
      })) {
        const [group, view, rest] = key.split('/');
        manifest.record({
          key,
          group,
          view,
          component: '',
          state: rest.replace(/@.*/, ''),
          size: rest.replace(/.*@/, ''),
          as: '',
          masks: [],
          status: 'skipped',
          shot: 'missing',
          durationMs: 0,
          retries: 0,
        });
      }
      const reading = memory?.stop();
      manifest.cost.memory = reading;
      manifest.cost.workers = 1;
      writeReport({ dir: ARTIFACTS, manifest: manifest.toJSON() });
      manifest.write();
      // Written again with the artifact size the manifest has now measured.
      const files = writeReport({ dir: ARTIFACTS, manifest: manifest.toJSON() });
      console.log(`views: report ${files.report}`);
      console.log(readFileSync(files.summary, 'utf8'));
      void seeded?.close?.();
    });
  });
}

/** The commit of the executor binary the run starts: the folder of its cached build is named for it. */
function executorSha() {
  try {
    return /\/ad4m-executor\/([0-9a-f]{7,40})\//.exec(executorBinary())?.[1] ?? 'custom build';
  } catch {
    return 'unknown';
  }
}

/** What a state's `open`, `ready` and `checks` are given as `world`. */
function stateWorld({ world, seeded, page, size }) {
  const spaceByName = (name) => {
    const found = Object.values(seeded.spaces).find((s) => s.name.toLowerCase() === String(name).toLowerCase());
    if (!found)
      throw new Error(
        `no seeded space "${name}"; the spaces are ${Object.values(seeded.spaces)
          .map((s) => s.name)
          .join(', ')}`,
      );
    return found;
  };
  return {
    app: world.app,
    executor: world.executor,
    version: WORLD_VERSION,
    clock: CLOCK,
    size,
    people: seeded.people,
    spaces: seeded.spaces,
    context: page.context(),
    /** The path of a seeded space's page: `spacePath('Quiet')`, `spacePath('Studio', '/calls')`. */
    spacePath: (name, path = '') => `/space/${spaceByName(name).url.replace('neighbourhood://', '')}${path}`,
    space: spaceByName,
  };
}

/** The checks every state gets: no page error, no console error that is not allowed, and at the phone size no overflow. */
async function commonChecks({ page, size, dev, from, allowlist, layout = true }) {
  const errors = pageErrors(dev.logs, from);
  assert.equal(errors.length, 0, `the page threw:\n${errors.join('\n')}`);
  const console_ = unallowedErrors(dev.logs, allowlist, from);
  assert.equal(console_.length, 0, `console errors that allowlist.json does not allow:\n${console_.join('\n')}`);
  if (layout && size === 'phone') {
    const problems = await overflowProblems(page);
    assert.equal(problems.length, 0, `the phone layout overflows:\n${problems.join('\n')}`);
  }
}

/** Compares a shot with its baseline and writes the diff files; resolves with the verdict and the relative file names. */
function judgeShot({ shot, full, baselines, dir }) {
  const baseline = readBaseline(baselines, WORLD_VERSION, full);
  const verdict = judge({ shot: { png: readFileSync(shot.file), aria: shot.aria }, baseline });
  const files = { shot: `shots/${full}.png`, aria: `shots/${full}.aria.txt` };
  if (shot.fullFile) files.full = `shots/${full.replace(/@phone$/, '@phone-full')}.png`;
  if (verdict.diff) {
    const file = join(dir, 'diffs', `${full}.diff.png`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, verdict.diff);
    files.diff = `diffs/${full}.diff.png`;
  }
  if (verdict.ariaChanged) {
    const file = join(dir, 'diffs', `${full}.aria.diff.txt`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${verdict.ariaDiff.join('\n')}\n`);
    files.ariaDiff = `diffs/${full}.aria.diff.txt`;
  }
  return { ...verdict, diff: undefined, files };
}

/** The baseline keys of the groups and sizes this run covered that it did not shoot. */
function missingBaselines({ baselines, entries, groups, sizes }) {
  const shot = new Set(entries.map((e) => e.key));
  const out = [];
  const walk = (dir, prefix) => {
    let names;
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of names) {
      if (entry.isDirectory()) walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      else if (entry.name.endsWith('.png')) {
        const key = `${prefix}${entry.name.replace(/\.png$/, '')}`;
        const size = key.replace(/.*@/, '');
        if (sizes.includes(size) && !shot.has(key)) out.push(key);
      }
    }
  };
  for (const group of groups) walk(join(baselines, WORLD_VERSION, group.group), `${group.group}/`);
  return out;
}
