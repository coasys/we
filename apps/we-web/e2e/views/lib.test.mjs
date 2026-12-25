import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, it } from 'vitest';

import {
  baselineFile,
  csv,
  discoverGroups,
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
  validateGroup,
  validateQuarantine,
  writeBaseline,
} from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const tmp = [];
// `base` inside this package for a file the test imports: vitest loads no module from outside it.
const scratch = (base = tmpdir()) => {
  const dir = mkdtempSync(join(base, '.we-views-lib-test-'));
  tmp.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of tmp) rmSync(dir, { recursive: true, force: true });
});
const good = () => ({
  group: 'demo',
  views: [
    { view: 'page', component: 'Page', states: [{ state: 'a', as: 'alice', open: () => '/', checks: () => {} }] },
  ],
});

describe('readConfig', () => {
  it('has both sizes, every group and the local baselines when nothing is set', () => {
    const config = readConfig({});
    assert.deepEqual(config.sizes, ['desktop', 'phone']);
    assert.equal(config.groups, null);
    assert.match(config.baselines, /view-baselines$/);
    assert.equal(config.update, false);
    assert.equal(config.workers, 1);
    assert.equal(config.deadlineMin, 90);
  });

  it('reads the WE_VIEWS_* settings', () => {
    const config = readConfig({
      WE_VIEWS_GROUPS: 'calls, app-settings',
      WE_VIEWS_SIZES: 'phone',
      WE_VIEWS_BASELINES: '/x',
      WE_VIEWS_UPDATE: '1',
      WE_VIEWS_PROMOTE: '/run',
      WE_VIEWS_FORCE: '1',
      WE_VIEWS_DEADLINE_MIN: '0',
      WE_VIEWS_WORKERS: '4',
    });
    assert.deepEqual(config.groups, ['calls', 'app-settings']);
    assert.deepEqual(config.sizes, ['phone']);
    assert.equal(config.baselines, '/x');
    assert.equal(config.update, true);
    assert.equal(config.promote, '/run');
    assert.equal(config.force, true);
    assert.equal(config.deadlineMin, 0);
    // Not implemented: the setting is read for the record and the run is one worker.
    assert.equal(config.workers, 1);
  });

  it('refuses a size it does not know and a deadline that is not minutes', () => {
    assert.throws(() => readConfig({ WE_VIEWS_SIZES: 'watch' }), /no size "watch"/);
    assert.throws(() => readConfig({ WE_VIEWS_DEADLINE_MIN: 'soon' }), /number of minutes/);
  });

  it('csv is null for nothing', () => {
    assert.equal(csv(''), null);
    assert.equal(csv(undefined), null);
    assert.deepEqual(csv('a,,b '), ['a', 'b']);
  });
});

describe('validateGroup', () => {
  it('takes a group with a way to open and a check for each state', () => {
    assert.equal(validateGroup(good(), 'demo.view.mjs').group, 'demo');
  });

  it('wants a check that is a function: a state is more than "the page rendered"', () => {
    const entry = good();
    delete entry.views[0].states[0].checks;
    assert.throws(() => validateGroup(entry, 'demo.view.mjs'), /demo\.view\.mjs: page\/a: `checks` must be a function/);
  });

  it('names the file in each refusal', () => {
    const open = good();
    open.views[0].states[0].open = 'go';
    assert.throws(() => validateGroup(open, 'f.view.mjs'), /f\.view\.mjs: page\/a: `open`/);
    const person = good();
    person.views[0].states[0].as = undefined;
    assert.throws(() => validateGroup(person, 'f.view.mjs'), /`as` names a person/);
    const twice = good();
    twice.views[0].states.push({ ...twice.views[0].states[0] });
    assert.throws(() => validateGroup(twice, 'f.view.mjs'), /page\/a is declared twice/);
    const size = good();
    size.views[0].states[0].sizes = ['watch'];
    assert.throws(() => validateGroup(size, 'f.view.mjs'), /no size "watch"/);
    const needs = good();
    needs.needs = ['attic'];
    assert.throws(() => validateGroup(needs, 'f.view.mjs'), /`needs` lists the seeded spaces/);
    assert.throws(() => validateGroup({ group: 'Demo', views: [] }, 'f.view.mjs'), /lowercase id/);
    assert.throws(() => validateGroup(null, 'f.view.mjs'), /must be \{ group, views \}/);
  });
});

describe('discoverGroups', () => {
  it('finds the real group files by name and checks them', async () => {
    const groups = await discoverGroups(join(HERE, 'groups'));
    assert.deepEqual(
      groups.map((g) => g.group),
      ['app-settings', 'before-session', 'calls', 'space-pages'],
    );
    for (const group of groups) {
      for (const view of group.views)
        for (const state of view.states) assert.equal(typeof state.checks, 'function', `${view.view}/${state.state}`);
    }
  });

  it('keeps the groups asked for, and refuses a name no file makes', async () => {
    const groups = await discoverGroups(join(HERE, 'groups'), ['calls']);
    assert.deepEqual(
      groups.map((g) => g.group),
      ['calls'],
    );
    await assert.rejects(discoverGroups(join(HERE, 'groups'), ['callz']), /no group callz; the groups are/);
  });

  it('refuses a file whose group is not its name', async () => {
    const dir = scratch(HERE);
    writeFileSync(
      join(dir, 'one.view.mjs'),
      "export default { group: 'two', views: [{ view: 'v', component: 'C', states: [{ state: 's', as: 'alice', open() {}, checks() {} }] }] };\n",
    );
    await assert.rejects(discoverGroups(dir), /the file must be named for it \(two\.view\.mjs\)/);
  });
});

describe('retryOnce', () => {
  it('runs once when it passes', async () => {
    let calls = 0;
    const result = await retryOnce(async () => ++calls);
    assert.deepEqual(result, { value: 1, retries: 0, firstError: null });
  });

  it('records a pass on the second go as one retry, and hands the attempt number on', async () => {
    const seen = [];
    const result = await retryOnce(async (n) => {
      seen.push(n);
      if (n === 0) throw new Error('first');
      return 'ok';
    });
    assert.deepEqual(seen, [0, 1]);
    assert.equal(result.value, 'ok');
    assert.equal(result.retries, 1);
    assert.equal(result.firstError.message, 'first');
  });

  it('throws the second error, carrying the first, and does not try a third time', async () => {
    let calls = 0;
    await assert.rejects(
      retryOnce(async () => {
        throw new Error(`go ${++calls}`);
      }),
      (error) => error.message === 'go 2' && error.firstError.message === 'go 1',
    );
    assert.equal(calls, 2);
  });

  it('runs `before` between the attempts', async () => {
    const order = [];
    await retryOnce(
      async (n) => {
        order.push(`try ${n}`);
        if (n === 0) throw new Error('x');
      },
      { before: () => order.push('between') },
    );
    assert.deepEqual(order, ['try 0', 'between', 'try 1']);
  });
});

describe('allowlist.json and quarantine.json', () => {
  it('needs a reason and an owner on every entry', () => {
    assert.throws(() => validateAllowlist([{ match: 'x', owner: 'me' }]), /every entry needs "reason"/);
    assert.throws(() => validateAllowlist([{ match: 'x', reason: 'why' }]), /every entry needs "owner"/);
    assert.throws(() => validateAllowlist([{ reason: 'why', owner: 'me' }]), /every entry needs "match"/);
    assert.throws(() => validateQuarantine([{ key: 'a/b/c', reason: 'flaky' }]), /every entry needs "owner"/);
    assert.deepEqual(validateAllowlist([]), []);
  });

  it('the files in the repository are valid', () => {
    validateAllowlist(readList(join(HERE, 'allowlist.json')));
    validateQuarantine(readList(join(HERE, 'quarantine.json')));
    for (const entry of readList(join(HERE, 'allowlist.json')))
      assert.ok(entry.reason.length > 20, 'a reason says why');
  });

  it('reads an absent file as an empty list', () => {
    assert.deepEqual(readList(join(scratch(), 'nothing.json')), []);
  });

  it('sets a state aside for every size, or for one', () => {
    const list = [
      { key: 'g/v/s', reason: 'r', owner: 'o' },
      { key: 'g/v/t@phone', reason: 'r', owner: 'o' },
    ];
    assert.ok(quarantined(list, 'g/v/s', 'desktop'));
    assert.ok(quarantined(list, 'g/v/s', 'phone'));
    assert.ok(quarantined(list, 'g/v/t', 'phone'));
    assert.equal(quarantined(list, 'g/v/t', 'desktop'), null);
  });

  it('allows console errors by substring or by /regex/, and never a page error', () => {
    const logs = [
      '[a/x] info: fine',
      '[a/x] error: ModelAdminStore: call failed RpcError: RPC error 403: ai.endpoints',
      '[a/x] error: something else broke',
      '[a/x] error: Failed to load 404 /asset-123.js',
      '[a/x] pageerror: ModelAdminStore: call failed',
    ];
    const allow = [
      { match: 'ModelAdminStore: call failed', reason: 'r', owner: 'o' },
      { match: '/Failed to load 404 \\/asset-\\d+\\.js/', reason: 'r', owner: 'o' },
    ];
    // The page error matches the allowlist text, and stays: allowlist entries are for console errors.
    assert.deepEqual(unallowedErrors(logs.slice(0, 4), allow), ['[a/x] error: something else broke']);
    assert.equal(pageErrors(logs).length, 1);
  });

  it('reads the log from `from`, which skips what an earlier state wrote', () => {
    const logs = ['[a/x] error: old', '[a/x] error: new'];
    assert.deepEqual(unallowedErrors(logs, [], 1), ['[a/x] error: new']);
    assert.deepEqual(pageErrors(['[a/x] pageerror: old', '[a/x] pageerror: new'], 1), ['[a/x] pageerror: new']);
  });
});

describe('baselines', () => {
  const shot = (dir, key, aria = 'text') => {
    const file = join(dir, `${key}.png`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'PNG');
    return { key, file, aria };
  };

  it('keeps one folder per world version and names each file for its key', () => {
    assert.equal(baselineFile('/b', 'world-v1', 'g/v/s@phone'), '/b/world-v1/g/v/s@phone.png');
    assert.equal(baselineFile('/b', 'world-v1', 'g/v/s@phone', 'aria.txt'), '/b/world-v1/g/v/s@phone.aria.txt');
  });

  it('writes a shot and its aria text, and reads them back; none is null', () => {
    const root = scratch();
    const run = scratch();
    assert.equal(readBaseline(root, 'world-v1', 'g/v/s@phone'), null);
    writeBaseline(root, 'world-v1', shot(run, 'g/v/s@phone', 'line one\nline two'));
    const back = readBaseline(root, 'world-v1', 'g/v/s@phone');
    assert.equal(back.png.toString(), 'PNG');
    assert.equal(back.aria, 'line one\nline two');
    assert.equal(readBaseline(root, 'world-v2', 'g/v/s@phone'), null);
  });

  it('promotes a run of the same world and no other', () => {
    const root = scratch();
    const run = scratch();
    shot(join(run, 'shots'), 'g/v/s@phone');
    writeFileSync(join(run, 'shots', 'g/v/s@phone.aria.txt'), 'aria\n');
    shot(join(run, 'shots'), 'h/v/s@phone');
    writeFileSync(join(run, 'shots', 'h/v/s@phone.aria.txt'), 'aria\n');
    writeFileSync(join(run, 'manifest.json'), JSON.stringify({ worldVersion: 'world-v1' }));
    writeFileSync(
      join(run, 'manifest.json'),
      JSON.stringify({
        worldVersion: 'world-v1',
        entries: [
          { key: 'g/v/s@phone', status: 'pass' },
          { key: 'h/v/s@phone', status: 'pass' },
        ],
      }),
    );
    const copied = promoteRun({ from: run, root, version: 'world-v1', groups: ['g'] });
    assert.equal(copied.length, 2);
    assert.ok(existsSync(join(root, 'world-v1', 'g/v/s@phone.png')));
    assert.ok(!existsSync(join(root, 'world-v1', 'h/v/s@phone.png')), 'only the groups asked for');
    assert.equal(readFileSync(join(root, 'world-v1', 'g/v/s@phone.aria.txt'), 'utf8'), 'aria\n');
    assert.throws(() => promoteRun({ from: run, root, version: 'world-v2' }), /is a run of world-v1/);
    assert.throws(() => promoteRun({ from: scratch(), root, version: 'world-v1' }), /has no manifest\.json/);
  });
});

describe('promoting a run', () => {
  const run = (entries, files) => {
    const dir = scratch();
    for (const key of files) {
      mkdirSync(dirname(join(dir, 'shots', key)), { recursive: true });
      writeFileSync(join(dir, 'shots', `${key}.png`), 'PNG');
      writeFileSync(join(dir, 'shots', `${key}.aria.txt`), 'aria\n');
    }
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ worldVersion: 'world-v1', entries }));
    return dir;
  };

  it('copies a state only when the run records it as passed', () => {
    const root = scratch();
    const from = run(
      [
        { key: 'g/v/ok@phone', status: 'pass' },
        { key: 'g/v/retry@phone', status: 'flaky' },
        { key: 'g/v/bad@phone', status: 'fail' },
      ],
      ['g/v/ok@phone', 'g/v/retry@phone', 'g/v/bad@phone', 'g/v/old@phone'],
    );
    const copied = promoteRun({ from, root, version: 'world-v1' });
    assert.deepEqual(copied.sort(), [
      'g/v/ok@phone.aria.txt',
      'g/v/ok@phone.png',
      'g/v/retry@phone.aria.txt',
      'g/v/retry@phone.png',
    ]);
    assert.ok(!existsSync(join(root, 'world-v1', 'g/v/bad@phone.png')), 'a failed state is no baseline');
    assert.ok(
      !existsSync(join(root, 'world-v1', 'g/v/old@phone.png')),
      'a leftover file of another run is no baseline',
    );
  });

  it('copies nothing when one requested group has no passed shot', () => {
    const root = scratch();
    const from = run([{ key: 'calls/c/a@phone', status: 'pass' }], ['calls/c/a@phone']);
    assert.throws(
      () => promoteRun({ from, root, version: 'world-v1', groups: ['calls', 'space-pages'] }),
      /holds no shots of space-pages/,
    );
    assert.ok(!existsSync(join(root, 'world-v1')), 'the accepted baselines did not change');
  });

  it('copies nothing when a passed state has no aria text', () => {
    const root = scratch();
    const from = run(
      [
        { key: 'g/v/a@phone', status: 'pass' },
        { key: 'g/v/b@phone', status: 'pass' },
      ],
      ['g/v/a@phone', 'g/v/b@phone'],
    );
    rmSync(join(from, 'shots', 'g/v/b@phone.aria.txt'));
    assert.throws(() => promoteRun({ from, root, version: 'world-v1' }), /g\/v\/b@phone/);
    assert.ok(!existsSync(join(root, 'world-v1')), 'the first state was not copied either');
  });
});

describe('sizesFor', () => {
  it('gives a state with no sizes the configured ones, so --sizes wide runs it', () => {
    assert.deepEqual(sizesFor({}, ['wide']), ['wide']);
    assert.deepEqual(sizesFor({}, ['desktop', 'phone']), ['desktop', 'phone']);
  });

  it('cuts a state that names sizes down to the configured ones', () => {
    assert.deepEqual(sizesFor({ sizes: ['desktop'] }, ['desktop', 'phone']), ['desktop']);
    assert.deepEqual(sizesFor({ sizes: ['desktop'] }, ['phone']), []);
  });
});

describe('setupFailureEntries', () => {
  it('gives every state of every size a failed entry that names the setup error', () => {
    const groups = [
      {
        group: 'g',
        views: [
          {
            view: 'v',
            component: 'V',
            states: [
              { state: 's', as: 'alice' },
              { state: 't', as: 'bob', sizes: ['phone'] },
            ],
          },
        ],
      },
    ];
    const entries = setupFailureEntries({
      groups,
      sizes: ['desktop', 'phone'],
      error: new Error('no name prompt'),
      worldVersion: 'world-v1',
    });
    assert.deepEqual(
      entries.map((e) => e.key),
      ['g/v/s@desktop', 'g/v/s@phone', 'g/v/t@phone'],
    );
    for (const e of entries) {
      assert.equal(e.status, 'fail');
      assert.match(e.failure, /setup failed: .*no name prompt/s);
    }
  });
});

describe('the runner loads the world only to capture', () => {
  it('has no static import of the world, so --promote needs no built backend', () => {
    const source = readFileSync(join(HERE, 'all.e2e.mjs'), 'utf8');
    assert.doesNotMatch(source, /^import .*from '(\.\/world|\.\.\/steps\/world)\.mjs'/m);
  });
});
