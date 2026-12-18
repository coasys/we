/**
 * What the documentation check reports, and what it leaves alone.
 *
 * The second half matters as much as the first: a check that cries wolf about a placeholder or a file
 * in another repository is one people learn to skip. Each tree here is a few files in memory.
 *
 * `node:test` rather than vitest: this is root tooling, the root has no test runner, and CI runs it
 * beside the check itself.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { anchorsIn, checkDocs, codeSpans, linksIn, pnpmCalls, splitFences } from './check-docs.mjs';

const BASE = {
  'package.json': JSON.stringify({ name: '@we/monorepo', scripts: { lint: '' } }),
  'docs/README.md': '# Docs\n\n[Guide](guide.md)\n',
  'docs/guide.md': '# The guide\n\n## Two `things` & more\n',
  'packages/a/package.json': JSON.stringify({ name: '@we/a-core', scripts: { 'test:live': '' } }),
  'packages/a/README.md': '# A\n',
  'packages/a/src/index.ts': '',
  'packages/a/src/kernels/layout.ts': '',
  'packages/b/package.json': JSON.stringify({ name: '@we/b' }),
  'packages/b/README.md': '# B\n',
  'packages/b/src/only.ts': '',
};

const faults = (extra, options = {}) => {
  const tree = { ...BASE, ...extra };
  return checkDocs({ files: Object.keys(tree), read: (file) => tree[file], allowed: ['elsewhere/'], ...options });
};
/** The faults on a package's page holding `text`. */
const onPage = (text, options) => faults({ 'packages/a/README.md': `# A\n\n${text}\n` }, options);

it('is quiet about a tree with nothing wrong', () => {
  assert.deepEqual(faults({}), []);
});

describe('what it reports', () => {
  for (const [name, text, message] of [
    ['a link to a missing page', '[x](gone.md)', /link to `gone\.md`/],
    ['a link defined by reference', '[x][y]\n\n[y]: ./gone.md', /link to `\.\/gone\.md`/],
    ['a missing heading', '[x](../../docs/guide.md#three)', /no heading/],
    ['a missing heading on the same page', '[x](#three)', /no heading/],
    ['a path from the root', 'see `packages/a/src/gone.ts`', /packages\/a\/src\/gone\.ts/],
    ['a missing folder', 'see `packages/gone/`', /packages\/gone\//],
    ["a path from the page's package", 'see `src/gone.ts`', /src\/gone\.ts/],
    ['a `src/` path that only another package has', 'see `src/only.ts`', /src\/only\.ts/],
    ['a path with a line number', 'see `src/gone.ts:12`', /src\/gone\.ts/],
    ['a package', 'import from `@we/gone`', /@we\/gone/],
    ['a package in a code block', "```ts\nimport { x } from '@we/gone/sub';\n```", /@we\/gone/],
    ['a root script', 'run `pnpm gone`', /pnpm gone/],
    ['a script in a code block', '```bash\npnpm gone\n```', /pnpm gone/],
    ["another package's script", 'run `pnpm --filter @we/a-core gone`', /@we\/a-core/],
    ['a script after a bare filter', '| `--filter @we/a-core gone` |', /@we\/a-core/],
    ['a command wrapped over a line', 'run `pnpm --filter\n@we/a-core gone`', /@we\/a-core/],
    ['a filter for no package', 'run `pnpm --filter gone lint`', /--filter gone/],
    ['a citation of a docs page', 'as docs/gone.md says', /docs\/gone\.md/],
    ['working notes', 'see notes/we/plan.md', /working notes/],
  ]) {
    it(name, () => {
      const found = onPage(text);
      assert.equal(found.length, 1, JSON.stringify(found));
      assert.match(found[0].message, message);
      assert.equal(found[0].file, 'packages/a/README.md');
      assert.ok(found[0].line >= 3);
    });
  }

  it('a citation or working notes in source and YAML', () => {
    const found = faults({
      'packages/a/src/index.ts': '/** See `docs/gone.md`. */',
      'ci.yaml': 'jobs:\n  # see notes/we/plan.md',
    });
    assert.deepEqual(
      found.map((f) => [f.file, f.line]),
      [
        ['ci.yaml', 2],
        ['packages/a/src/index.ts', 1],
      ],
    );
  });

  it('a page that nothing under docs/ links to', () => {
    const found = faults({ 'docs/lost.md': '# Lost\n', 'README.md': '[x](docs/lost.md)\n' });
    assert.deepEqual(
      found.map((f) => f.file),
      ['docs/lost.md'],
    );
  });
});

describe('what it leaves alone', () => {
  for (const [name, text] of [
    ['a good link and heading', '[x](../../docs/guide.md#two-things--more)'],
    ['a link to the web', '[x](https://example.com/gone.md)'],
    ['a link written as an example', 'write `[x](gone.md)`'],
    ['a link in a code block', '```md\n[x](gone.md)\n```'],
    ['a path in each of its places', '`packages/a/src/index.ts`, `src/index.ts`, `a/src/index.ts`'],
    ['a path from a folder under discussion', '`kernels/layout.ts`'],
    ['a path from a package by its short name', '`a-core/src/index.ts`'],
    ['a path in a package the paragraph names', '`@we/b` keeps it in `src/only.ts`'],
    ['a placeholder', '`packages/<name>/src/x.ts`, `packages/*/x.ts`, `packages/a/{x,y}.ts`, `src/MyThing/`'],
    ['two words with a slash', '`and/or`, `text/html`, `solid-js/store`, `./board`'],
    ['a path in another repository', '`elsewhere/src/x.rs`'],
    ['a wildcard of packages', '`@we/backend-*` and `@we/<name>`'],
    ['real commands', '`pnpm lint`, `pnpm install`, `pnpm -r run test:live`, `pnpm --filter @we/a-core test:live`'],
    ["the page's own script", '`pnpm test:live`'],
    ['a command after `cd`', '```bash\ncd packages/a && pnpm test:live\n```'],
    ['a command with no pnpm in it', '```bash\nnpm gone\n# pnpm gone\n```'],
    ['notes that are not a path to them', 'the `/notes/today` route, release-notes/x and field notes'],
  ]) {
    it(name, () => assert.deepEqual(onPage(text), []));
  }

  it('a path git ignores, which is build output', () => {
    const ignored = (paths) => new Set(paths.filter((path) => path.startsWith('packages/a/dist')));
    assert.deepEqual(onPage('`dist/index.js`', { ignored }), []);
    assert.equal(onPage('`packages/a/lib/index.js`', { ignored }).length, 1);
  });

  it('what a dated decision says was there', () => {
    const name = 'docs/decisions/2026-01-01-x.md';
    const tree = { 'docs/README.md': '[Guide](guide.md) [x](decisions/2026-01-01-x.md)\n' };
    assert.deepEqual(faults({ ...tree, [name]: '`docs/internal/` is gone\n' }), []);
    assert.equal(faults({ ...tree, [name]: '[x](gone.md)\n' }).length, 1);
  });

  it('a page reached through its folder', () => {
    const tree = {
      'docs/README.md': '[Guide](guide.md) [Spec](spec/)\n',
      'docs/spec/README.md': '[x](x.md)\n',
      'docs/spec/x.md': '# X\n',
    };
    assert.deepEqual(faults(tree), []);
  });
});

describe('how it reads a page', () => {
  it('gives repeated headings the ids GitHub does', () => {
    const ids = anchorsIn('# A `b_c` (d)\n\n## Same\n\n## Same\n\n```\n# not one\n```\n<a id="own"></a>\n');
    assert.deepEqual([...ids], ['a-b_c-d', 'same', 'same-1', 'own']);
  });

  it('keeps offsets when it blanks a code block', () => {
    const text = 'a\n\n```sh\npnpm x\n```\n\nb';
    const { prose, fences } = splitFences(text);
    assert.equal(prose.length, text.length);
    assert.deepEqual(fences, [{ lang: 'sh', start: 9, body: 'pnpm x\n' }]);
  });

  it('reads spans and links', () => {
    assert.deepEqual(
      codeSpans('`a` ``b`c`` `d\ne`').map((s) => s.text),
      ['a', 'b`c', 'd e'],
    );
    assert.deepEqual(
      linksIn('[a](b.md "t") ![c](<d.png>) [`e`](f_(g).md)').map((l) => l.target),
      ['b.md', 'd.png', 'f_(g).md'],
    );
  });

  it('reads a command past its settings and flags', () => {
    const [call] = pnpmCalls("A_B=1 pnpm -r --filter '@we/a-core...' run test:live -- --x");
    assert.equal(call.filter, '@we/a-core...');
    assert.equal(call.script, 'test:live');
  });
});
