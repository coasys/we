import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { listing, parseArgs, plan, SUITES } from './e2e.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const shown = (steps) => steps.map((s) => [s.label, s.command, ...s.args].join(' '));

describe('parseArgs', () => {
  it('reads a suite and its flags, in either spelling', () => {
    assert.deepEqual(parseArgs(['spaces', '--tier', 'real', '--only=v2,v4', '--no-build']), {
      suite: 'spaces',
      tier: 'real',
      only: 'v2,v4',
      build: false,
    });
  });

  it('takes no arguments as a request for the list', () => {
    assert.equal(parseArgs([]).suite, undefined);
  });

  it('refuses an unknown flag, a flag without its value, and two suites', () => {
    assert.throws(() => parseArgs(['calls', '--fast']), /Unknown flag --fast/);
    assert.throws(() => parseArgs(['spaces', '--tier']), /--tier needs a value/);
    assert.throws(() => parseArgs(['spaces', '--tier', '--no-build']), /--tier needs a value/);
    assert.throws(() => parseArgs(['calls', 'spaces']), /One suite at a time/);
  });
});

describe('plan', () => {
  it('builds, fetches the executor, then runs', () => {
    assert.deepEqual(shown(plan(parseArgs(['calls']))), [
      'build pnpm build:web',
      'executor pnpm ad4m:executor',
      'run pnpm --filter @we/app-web test:live',
    ]);
  });

  it('builds the spaces suite with the Coasys seed and passes the tier and the verticals on', () => {
    const steps = plan(parseArgs(['spaces', '--tier', 'stub', '--only', 'v1']));
    assert.deepEqual(steps[0].env, { WE_SEED: 'seeds/coasys.seed.json' });
    assert.deepEqual(steps.at(-1).env, { COASYS_SPACES_TIER: 'stub', COASYS_SPACES_ONLY: 'v1' });
    assert.equal(steps.at(-1).args.at(-1), 'test:spaces');
  });

  it('runs feed-scale with the Coasys seed on the build and the run step', () => {
    const steps = plan(parseArgs(['feed-scale']));
    const build = steps.find((s) => s.args.includes('build:web'));
    assert.deepEqual(build.env, { WE_SEED: 'seeds/coasys.seed.json' });
    assert.deepEqual(steps.at(-1).env, { WE_SEED: 'seeds/coasys.seed.json' });
    assert.equal(steps.at(-1).args.at(-1), 'test:feed-scale');
  });

  it('skips the build with --no-build, and the executor for a suite that runs none', () => {
    assert.deepEqual(shown(plan(parseArgs(['calls', '--no-build']))), [
      'executor pnpm ad4m:executor',
      'run pnpm --filter @we/app-web test:live',
    ]);
    assert.deepEqual(shown(plan(parseArgs(['browser-layout', '--no-build']))), [
      'run pnpm --filter @we/app-shell test:browser',
    ]);
  });

  it('runs the views suite with the Coasys seed and passes its flags on as WE_VIEWS_* settings', () => {
    const steps = plan(parseArgs(['views', '--groups', 'calls,app-settings', '--sizes=phone', '--update-baseline']));
    assert.deepEqual(steps[0].env, { WE_SEED: 'seeds/coasys.seed.json' });
    assert.deepEqual(steps.at(-1).env, {
      WE_SEED: 'seeds/coasys.seed.json',
      WE_VIEWS_GROUPS: 'calls,app-settings',
      WE_VIEWS_SIZES: 'phone',
      WE_VIEWS_UPDATE: '1',
    });
    assert.equal(steps.at(-1).args.at(-1), 'test:views');
  });

  it('promotes a finished run with no build and no executor', () => {
    const steps = plan(parseArgs(['views', '--promote', '/tmp/a-run']));
    assert.deepEqual(shown(steps), ['run pnpm --filter @we/app-web test:views']);
    assert.equal(steps[0].env.WE_VIEWS_PROMOTE, '/tmp/a-run');
    assert.throws(() => plan(parseArgs(['views', '--promote', '/tmp/a-run', '--update-baseline'])), /takes no/);
  });

  it('resolves a relative --promote path against the directory the command was run from', () => {
    const steps = plan(parseArgs(['views', '--promote', 'artifacts/run']), '/work/here');
    assert.equal(steps[0].env.WE_VIEWS_PROMOTE, '/work/here/artifacts/run');
  });

  it('refuses the views flags on another suite', () => {
    assert.throws(() => plan(parseArgs(['calls', '--groups', 'calls'])), /apply to the views suite/);
    assert.throws(() => plan(parseArgs(['views', '--tier', 'stub'])), /apply to the spaces suite/);
  });

  // The custody crates and their live test moved to ad4m (`ad4m-custody/tests/live.rs`).
  it('has no custody suite: its test runs in ad4m', () => {
    assert.throws(() => plan(parseArgs(['custody-live'])), /custody-live/);
  });

  it('refuses a suite that does not exist, and the spaces flags on another suite', () => {
    assert.throws(() => plan(parseArgs(['nope'])), /No suite called nope/);
    assert.throws(() => plan(parseArgs(['calls', '--tier', 'stub'])), /apply to the spaces suite/);
    assert.throws(() => plan(parseArgs(['spaces', '--tier', 'fake'])), /one of stub, real/);
  });
});

describe('the suites', () => {
  it('lists every suite', () => {
    const text = listing();
    for (const name of Object.keys(SUITES)) assert.match(text, new RegExp(`^  ${name} `, 'm'));
  });

  it('name scripts that exist in the packages they filter to', () => {
    const scripts = (dir) => JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')).scripts;
    const where = {
      '@we/app-web': 'apps/we-web',
      '@we/app-shell': 'packages/app-shell',
      '@we/primitives': 'packages/design-system/3-primitives',
    };
    const root = scripts('.');
    for (const suite of Object.values(SUITES)) {
      for (const step of [...suite.build, ...suite.run]) {
        if (step.command !== 'pnpm') continue;
        const [first, second, third] = step.args;
        if (first === '--filter' && where[second]) assert.ok(scripts(where[second])[third], `${second} ${third}`);
        else if (first !== '--filter') assert.ok(root[first], first);
      }
    }
  });
});
