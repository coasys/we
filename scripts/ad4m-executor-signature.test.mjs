/**
 * The signature on ad4m's executor manifest. ad4m's publish job signs `manifest.json` with
 * `ssh-keygen -Y sign` (namespace `ad4m-executor`) and publishes `manifest.json.sig` beside it; the
 * download checks it against the key pinned in `.github/executor-signers` before it uses the
 * binary. These tests sign with a throwaway key, serve a fake publish folder, and run the real
 * `ssh-keygen -Y verify`.
 *
 * `node:test` rather than vitest: root tooling, and the workflows that use the script run these.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';

import { fetchExecutor, Mismatch, NotPublished } from './ad4m-executor-download.mjs';

const COMMIT = 'a'.repeat(40);
const ORIGIN = 'https://executor.ad4m.dev';
const BINARY = Buffer.from('#!/bin/sh\necho ad4m\n'.repeat(50));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

let dir;
let realFetch;

/** A throwaway ed25519 key: its private file, and an allowed-signers file that trusts it. */
function makeKey(name) {
  const key = join(dir, name);
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', key]);
  const pub = readFileSync(`${key}.pub`, 'utf8').split(' ').slice(0, 2).join(' ');
  const signers = join(dir, `${name}.signers`);
  writeFileSync(signers, `# throwaway\nad4m-executor namespaces="ad4m-executor" ${pub}\n`);
  return { key, signers };
}

/** What `executor-sign.sh` makes: the signature of a file under the executor namespace. */
function sign(key, bytes, namespace = 'ad4m-executor') {
  const file = join(dir, 'to-sign');
  writeFileSync(file, bytes);
  rmSync(`${file}.sig`, { force: true });
  execFileSync('ssh-keygen', ['-q', '-Y', 'sign', '-f', key, '-n', namespace, file]);
  return readFileSync(`${file}.sig`);
}

function manifestFor(compressed) {
  return Buffer.from(
    JSON.stringify({
      commit: COMMIT,
      platform: 'linux-x64',
      file: 'ad4m-executor.gz',
      sha256: sha256(compressed),
      glibc: '2.39',
      size: BINARY.length,
    }),
  );
}

/** Serves a publish folder: GitHub says the build passed; the files are `files` (a missing one is a 404). */
function serve(files) {
  globalThis.fetch = async (url) => {
    url = String(url);
    if (url.includes('/statuses')) {
      return Response.json([{ context: 'ci/circleci: build', state: 'success', target_url: 'x' }]);
    }
    const name = url.slice(`${ORIGIN}/${COMMIT}/`.length);
    return name in files ? new Response(files[name]) : new Response('', { status: 404 });
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'executor-signature-'));
  realFetch = globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  rmSync(dir, { recursive: true, force: true });
});

describe('the executor manifest is signed; the download verifies it before the binary is used', () => {
  it('accepts a manifest signed by the pinned key', async () => {
    const { key, signers } = makeKey('good');
    const compressed = gzipSync(BINARY);
    const manifest = manifestFor(compressed);
    serve({
      'manifest.json': manifest,
      'manifest.json.sig': sign(key, manifest),
      'ad4m-executor.gz': compressed,
    });
    assert.deepEqual((await fetchExecutor(COMMIT, { signers })).binary, BINARY);
  });

  it('does not use a manifest with no signature, and leaves it to be compiled', async () => {
    const { signers } = makeKey('good');
    const compressed = gzipSync(BINARY);
    serve({ 'manifest.json': manifestFor(compressed), 'ad4m-executor.gz': compressed });
    await assert.rejects(
      () => fetchExecutor(COMMIT, { signers }),
      (e) => e instanceof NotPublished && /no signature/.test(e.message),
    );
  });

  it('refuses a signature by another key', async () => {
    const { signers } = makeKey('good');
    const other = makeKey('other');
    const compressed = gzipSync(BINARY);
    const manifest = manifestFor(compressed);
    serve({
      'manifest.json': manifest,
      'manifest.json.sig': sign(other.key, manifest),
      'ad4m-executor.gz': compressed,
    });
    await assert.rejects(
      () => fetchExecutor(COMMIT, { signers }),
      (e) => e instanceof Mismatch && /signature does not verify/.test(e.message),
    );
  });

  it('refuses a signature made for another namespace', async () => {
    const { key, signers } = makeKey('good');
    const compressed = gzipSync(BINARY);
    const manifest = manifestFor(compressed);
    serve({
      'manifest.json': manifest,
      'manifest.json.sig': sign(key, manifest, 'something-else'),
      'ad4m-executor.gz': compressed,
    });
    await assert.rejects(() => fetchExecutor(COMMIT, { signers }), Mismatch);
  });

  it('refuses a binary changed after signing, though the manifest was rewritten to match it', async () => {
    const { key, signers } = makeKey('good');
    const signed = manifestFor(gzipSync(BINARY));
    const changed = gzipSync(Buffer.from('#!/bin/sh\necho changed\n'));
    serve({
      'manifest.json': manifestFor(changed),
      'manifest.json.sig': sign(key, signed),
      'ad4m-executor.gz': changed,
    });
    await assert.rejects(
      () => fetchExecutor(COMMIT, { signers }),
      (e) => e instanceof Mismatch && /signature does not verify/.test(e.message),
    );
  });

  it('refuses a binary changed after signing, whose manifest still names the signed sha256', async () => {
    const { key, signers } = makeKey('good');
    const manifest = manifestFor(gzipSync(BINARY));
    serve({
      'manifest.json': manifest,
      'manifest.json.sig': sign(key, manifest),
      'ad4m-executor.gz': gzipSync(Buffer.from('#!/bin/sh\necho changed\n')),
    });
    await assert.rejects(() => fetchExecutor(COMMIT, { signers }), Mismatch);
  });

  it('fails closed, saying so, while no signing key is pinned', async () => {
    const { key } = makeKey('good');
    const signers = join(dir, 'empty.signers');
    writeFileSync(signers, '# no key yet\n');
    const compressed = gzipSync(BINARY);
    const manifest = manifestFor(compressed);
    serve({
      'manifest.json': manifest,
      'manifest.json.sig': sign(key, manifest),
      'ad4m-executor.gz': compressed,
    });
    await assert.rejects(
      () => fetchExecutor(COMMIT, { signers }),
      (e) => e instanceof Mismatch && /no executor signing key is pinned/.test(e.message),
    );
  });

  it('the committed signers file lists only ed25519 keys for the executor namespace', () => {
    const text = readFileSync(new URL('../.github/executor-signers', import.meta.url), 'utf8');
    for (const line of text.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'))) {
      assert.match(line, /^ad4m-executor namespaces="ad4m-executor" ssh-ed25519 [A-Za-z0-9+/=]+$/);
    }
  });
});
