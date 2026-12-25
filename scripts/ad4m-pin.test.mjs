/**
 * The pin reader's contract: it reads the two forms a pin may take, and refuses everything else
 * rather than guessing. Every workflow that builds an executor, gates a merge or labels a preview
 * reads the pin through it, so one that quietly misread a pin would build, test and admit the wrong
 * ad4m everywhere at once.
 *
 * `node:test` rather than vitest: this is root tooling and the root has no test runner. The merge
 * gate runs these where it uses the reader.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  crateOnRev,
  executorCommit,
  lockfileSnapshots,
  PACKAGES,
  parsePin,
  PinError,
  readBasePin,
  ROOT,
  rustCommit,
  RUST_MANIFESTS,
  snapshotUrl,
  withIntegrity,
} from './ad4m-pin.mjs';

const SHA = 'ee40d1143a72650039e6e847810f6e795320e58c';
const OTHER = '2343daaeac8d62f1e8ad7e975a77c85c281c2876';
const both = (sdk, connect = sdk, wasm = sdk) => ({ [PACKAGES[0]]: sdk, [PACKAGES[1]]: connect, [PACKAGES[2]]: wasm });
const snapshots = (sdk, connect = sdk, wasm = sdk) =>
  both(snapshotUrl(PACKAGES[0], sdk), snapshotUrl(PACKAGES[1], connect), snapshotUrl(PACKAGES[2], wasm));

describe('what the pin reads as', () => {
  it('a version', () => {
    assert.deepEqual(parsePin(both('0.13.1-staging.2')), { kind: 'version', version: '0.13.1-staging.2' });
  });

  it('a release version', () => {
    assert.deepEqual(parsePin(both('0.14.0')), { kind: 'version', version: '0.14.0' });
  });

  it('a snapshot, by its full commit', () => {
    assert.deepEqual(parsePin(snapshots(SHA)), { kind: 'snapshot', commit: SHA });
  });
});

describe('what the pin refuses', () => {
  const refuses = (overrides, pattern) =>
    assert.throws(
      () => parsePin(overrides),
      (e) => e instanceof PinError && pattern.test(e.message),
    );

  it('a short sha, naming the command that expands it', () => {
    refuses(snapshots(SHA.slice(0, 9)), /short sha.*pnpm bump:ad4m ee40d1143/);
  });

  it('core and connect from different commits', () => {
    refuses(snapshots(SHA, OTHER), /different ad4m commits/);
  });

  it('the identity core from another commit than the SDK', () => {
    refuses(snapshots(SHA, SHA, OTHER), /@coasys\/identity-wasm are pinned to different ad4m commits/);
  });

  it('core and connect at different versions', () => {
    refuses(both('0.13.1-staging.2', '0.13.1-staging.1'), /Pin all of them to one version/);
  });

  it('one by version and the other by snapshot', () => {
    refuses(
      both('0.13.1-staging.2', snapshotUrl(PACKAGES[1], SHA), snapshotUrl(PACKAGES[2], SHA)),
      /by version and .* by snapshot/,
    );
  });

  for (const [name, spec] of [
    ['another host', `https://example.com/coasys/ad4m/@coasys/ad4m@${SHA}`],
    ['another repository', `https://pkg.pr.new/someone/ad4m/@coasys/ad4m@${SHA}`],
    ['the wrong package in the URL', snapshotUrl(PACKAGES[1], SHA)],
    ['a pull request number instead of a commit', 'https://pkg.pr.new/coasys/ad4m/@coasys/ad4m@1427'],
    ['a range', '^0.13.0'],
    ['a tag', 'next'],
    ['a local link', 'link:../ad4m/core'],
  ]) {
    it(name, () =>
      refuses(
        both(spec, snapshotUrl(PACKAGES[1], SHA), snapshotUrl(PACKAGES[2], SHA)),
        /neither an npm version nor|by .* and .* by/,
      ),
    );
  }

  it('a missing override', () => {
    refuses({ [PACKAGES[0]]: '0.13.1-staging.2', [PACKAGES[1]]: '0.13.1-staging.2' }, /has no override/);
  });
});

describe("what a base branch's pin reads as", () => {
  const text = (overrides) => JSON.stringify({ pnpm: { overrides } });

  it('the @coasys/ad4m override alone, so a base that pins only it still reads', () =>
    assert.deepEqual(readBasePin(text({ [PACKAGES[0]]: snapshotUrl(PACKAGES[0], SHA) })), {
      kind: 'snapshot',
      commit: SHA,
    }));

  it('refuses a base with no @coasys/ad4m override', () =>
    assert.throws(
      () => readBasePin(text({})),
      (e) => e instanceof PinError && /has no override/.test(e.message),
    ));
});

describe('integrity in the lockfile', () => {
  const sdk = snapshotUrl(PACKAGES[0], SHA);
  const connect = snapshotUrl(PACKAGES[1], SHA);
  const lockfile = [
    'packages:',
    '',
    `  '@coasys/ad4m@${sdk}':`,
    `    resolution: {tarball: ${sdk}}`,
    '    version: 0.13.1-staging.2',
    '',
    `  '@coasys/connect@${connect}':`,
    `    resolution: {tarball: ${connect}}`,
    '    version: 0.13.1-staging.2',
    '',
    '  zod@3.23.8:',
    '    resolution: {integrity: sha512-zod}',
    '',
  ].join('\n');

  it('finds each snapshot, and that neither has integrity yet', () => {
    assert.deepEqual(lockfileSnapshots(lockfile), [
      { tarball: sdk, integrity: undefined },
      { tarball: connect, integrity: undefined },
    ]);
  });

  it('writes integrity into the resolution, and nothing else', () => {
    const written = withIntegrity(lockfile, { [sdk]: 'sha512-core', [connect]: 'sha512-connect' });
    assert.match(
      written,
      new RegExp(`resolution: \\{integrity: sha512-core, tarball: ${sdk.replace(/[.@/]/g, '\\$&')}\\}`),
    );
    assert.deepEqual(
      lockfileSnapshots(written).map((s) => s.integrity),
      ['sha512-core', 'sha512-connect'],
    );
    assert.equal(written.split('\n').length, lockfile.split('\n').length);
    assert.match(written, /resolution: \{integrity: sha512-zod\}/);
  });

  it('leaves a tarball it has no integrity for alone', () => {
    assert.equal(withIntegrity(lockfile, { [sdk]: 'sha512-core' }).includes(`{tarball: ${connect}}`), true);
  });
});

describe('the Rust manifests that take ad4m by commit', () => {
  it('are the Tauri template and the phone app library, which exist', () => {
    assert.deepEqual(RUST_MANIFESTS, ['apps/we-tauri/src-tauri/Cargo.toml.template', 'apps/we-mobile/rust/Cargo.toml']);
    for (const path of RUST_MANIFESTS) assert.ok(existsSync(join(ROOT, path)), `${path} is missing`);
  });

  // A version pin (a release) has its commit on npm, not here: this reads only a snapshot's.
  it('name the commit package.json pins', (t) => {
    const pin = parsePin(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).pnpm.overrides);
    if (pin.kind !== 'snapshot') return t.skip('pinned by version');
    for (const path of RUST_MANIFESTS) {
      assert.equal(rustCommit(readFileSync(join(ROOT, path), 'utf8')), pin.commit, path);
    }
  });
});

describe('the commit the Rust manifests build against', () => {
  const dep = (name, rev) => `${name} = { git = "https://github.com/coasys/ad4m", rev = "${rev}" }`;

  it('is the rev its ad4m dependencies share', () => {
    assert.equal(rustCommit([dep('ad4m-identity-client', SHA), dep('ad4m-identity-core', SHA)].join('\n')), SHA);
  });

  it('is unknown when the revs disagree', () => {
    assert.equal(
      rustCommit([dep('ad4m-identity-client', SHA), dep('ad4m-identity-core', OTHER)].join('\n')),
      undefined,
    );
  });

  it('is unknown with no ad4m dependency', () => {
    assert.equal(rustCommit('serde = "1"'), undefined);
  });
});

describe('whether a Rust crate is on a commit', () => {
  const manifest = (rev) => `ad4m-ldk = { git = "https://github.com/coasys/ad4m", rev = "${rev}" }`;
  const source = (rev) => `source = "git+https://github.com/coasys/ad4m?rev=${rev}#${rev}"`;

  it('is, when the manifest and every ad4m source in its lockfile name it', () => {
    assert.equal(crateOnRev(manifest(SHA), [source(SHA), source(SHA)].join('\n'), SHA), true);
  });

  it('is not while the manifest names another', () => {
    assert.equal(crateOnRev(manifest(OTHER), source(SHA), SHA), false);
  });

  // A crate that resolves another by path takes that crate's revs: its own manifest can be on the
  // commit, or not move at all, while its lockfile still holds the old one.
  it('is not while the lockfile still resolves another', () => {
    assert.equal(crateOnRev(manifest(SHA), source(OTHER), SHA), false);
    assert.equal(crateOnRev(manifest(SHA), [source(SHA), source(OTHER)].join('\n'), SHA), false);
  });

  it('is not with a lockfile that resolves no ad4m at all', () => {
    assert.equal(crateOnRev(manifest(SHA), 'name = "serde"', SHA), false);
  });
});

describe('the commit whose executor runs', () => {
  const version = { kind: 'version', version: '0.13.1-staging.18' };
  const realFetch = globalThis.fetch;
  const npm = (respond) => {
    globalThis.fetch = async () => respond();
  };
  const restore = () => {
    globalThis.fetch = realFetch;
  };

  it("is a snapshot's commit, without asking npm", async () => {
    npm(() => assert.fail('asked npm'));
    try {
      assert.equal(await executorCommit({ kind: 'snapshot', commit: SHA }, () => OTHER), SHA);
    } finally {
      restore();
    }
  });

  it("is a version's npm gitHead when npm answers", async () => {
    npm(() => new Response(JSON.stringify({ gitHead: SHA })));
    try {
      assert.equal(await executorCommit(version, () => OTHER), SHA);
    } finally {
      restore();
    }
  });

  it("is the Rust manifests' commit when npm is out of reach", async () => {
    npm(() => {
      throw new TypeError('fetch failed');
    });
    try {
      assert.equal(await executorCommit(version, () => SHA), SHA);
    } finally {
      restore();
    }
  });

  it('fails when npm is out of reach and the Rust manifests name no commit', async () => {
    npm(() => {
      throw new TypeError('fetch failed');
    });
    try {
      await assert.rejects(
        executorCommit(version, () => undefined),
        TypeError,
      );
    } finally {
      restore();
    }
  });

  it('fails, not falls back, when npm does not know the version', async () => {
    npm(() => new Response('', { status: 404 }));
    try {
      await assert.rejects(
        executorCommit(version, () => SHA),
        PinError,
      );
    } finally {
      restore();
    }
  });
});
