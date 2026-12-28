#!/usr/bin/env node
// Does everything the documentation points at exist?
//
// A renamed file, a removed script or a moved page leaves every sentence that named it looking exactly
// as right as before, and nothing compiles a sentence. This reads every Markdown file and checks the
// parts of it that name something in the repository:
//
//   - relative links, and the headings they point at
//   - paths in backticks, read from the repository root, the page's own folder or its package
//   - `@we/*` package names
//   - `pnpm <script>` and `--filter <package> <script>` commands
//   - that each page under docs/ can be reached by links from docs/README.md
//
// and, in source and YAML too, citations of a docs page that does not exist or of working notes,
// which are kept outside the repository where no reader can follow them.
//
// Existence is asked of git, not the disk, so build output on your machine cannot hide a fault that CI
// would report. A missing path that git ignores is build output, and is fine to name.
//
// A false alarm teaches people to ignore this, so each rule reads only what it can be sure of: a
// backticked `a/b` is a path when it ends like a file or its first folder is real, and a placeholder
// (`<name>`, `*`, `…`) is never one. Prefer narrowing a rule to adding to ALLOWED_PATHS.
//
// Run: pnpm check:docs

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';

/** Starts of paths that are right to name and are not in this repository. */
const ALLOWED_PATHS = [
  // The ad4m repository.
  '.circleci/',
  'ad4m-custody/',
  'ad4m-phone-custody/',
  'core/src/model/',
  'mental-models/',
  'model_query/',
  'rust-executor/',
  'scripts/build-we.sh',
  'scripts/coasys-spaces.sh',
  'scripts/feed-scale.sh',
  'scripts/local-universe',
  'scripts/perf/record',
  // The same, from the ad4m-phone-custody crate, which the phone app's README describes.
  'src/checkpoint.rs',
  'src/ports.rs',
  'src/vault.rs',
  // The coasys.id site, in the coasys/identity-services repository.
  'apps/identity-site',
  // Files the phone app writes on the phone.
  'no_backup/',
  // The module a reader of docs/guides/writing-a-module.md makes.
  'packages/module-system/bookmarks/',
  // Named to say it must not be added.
  '.claude/CLAUDE.md',
];

/** Names that are not workspace packages: one that is gone, named to say why, and an import alias. */
const ALLOWED_PACKAGES = new Set([
  // docs/architecture/package-conventions.md: the package that should not have been one.
  '@we/utils',
  // The alias a build gives the seed it was made for (scripts/seed-vite.mjs).
  '@we/seed-file',
]);

/** Records of a moment, which rightly name what has since gone. Their links are still checked. */
const RECORD = /(^|\/)(CHANGELOG\.md|decisions\/\d{4}-\d\d-\d\d-[^/]+\.md)$/;

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|rs|css|scss|html|toml|ya?ml|sh)$/;
/** An ending that makes a backticked token a file rather than a pair of words. */
const FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|rs|css|scss|html|toml|ya?ml|sh|json|md|mdc|template|swift|kt)$/;

/** pnpm's own commands, which are not scripts. */
const PNPM_COMMANDS = new Set(
  (
    'add approve-builds audit bin cat-file config create dedupe deploy dlx env exec fetch help i import info init ' +
    'install licenses link list ls outdated pack patch patch-commit prune publish rebuild remove rm root self-update ' +
    'setup store unlink up update upgrade view why'
  ).split(' '),
);

const blank = (text) => text.replace(/[^\n]/g, ' ');

/** The fenced blocks of a page, and the page with them blanked out so offsets still hold. */
export function splitFences(text) {
  const fences = [];
  let open = null;
  let at = 0;
  const prose = text.split(/(?<=\n)/).map((line) => {
    const start = at;
    at += line.length;
    const mark = /^[\s>]*(?:[-*+]\s+|\d+\.\s+)?(`{3,}|~{3,})\s*([\w-]*)([^\n]*)/.exec(line);
    if (open) {
      if (mark && mark[1].startsWith(open.mark) && !mark[2] && !mark[3].trim()) {
        fences.push({ lang: open.lang, start: open.start, body: text.slice(open.start, start) });
        open = null;
      }
      return blank(line);
    }
    if (!mark || mark[3].includes('`')) return line;
    open = { mark: mark[1], lang: mark[2], start: at };
    return blank(line);
  });
  if (open) fences.push({ lang: open.lang, start: open.start, body: text.slice(open.start) });
  return { fences, prose: prose.join('') };
}

/** Code spans, which may wrap over a line but not over a blank one. */
export function codeSpans(prose) {
  return [...prose.matchAll(/(?<!`)(`+)(?!`)((?:(?!\n\s*\n)[\s\S])*?[^`])\1(?!`)/g)].map((m) => ({
    index: m.index,
    length: m[0].length,
    text: m[2].replace(/\s*\n[\s>]*/g, ' ').trim(),
  }));
}

/** Link and image targets, with code spans left out: `[a](b)` in backticks is an example. */
export function linksIn(prose) {
  let text = prose.replace(/<!--[\s\S]*?-->/g, blank);
  for (const { index, length } of codeSpans(text))
    text =
      text.slice(0, index) + blank(text.slice(index, index + length)).replace(/ /g, 'x') + text.slice(index + length);
  const inline = text.matchAll(/\]\(\s*<?([^\s()<>]+(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s+["'(][^)]*)?\s*\)/g);
  const defined = text.matchAll(/^ {0,3}\[[^\]^][^\]]*\]:\s*<?([^\s>]+)>?/gm);
  const html = text.matchAll(/<(?:a|img)\s[^>]*?(?:href|src)="([^"]+)"/g);
  return [...inline, ...defined, ...html].map((m) => ({ index: m.index, target: m[1] }));
}

/** The ids GitHub gives a page's headings, plus any set by hand. */
export function anchorsIn(text) {
  const { prose } = splitFences(text);
  const seen = new Map();
  const ids = new Set();
  const heading = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$|^([^\s#>|-][^\n]*)\n(?:=+|-+)[ \t]*$/gm;
  for (const m of prose.matchAll(heading)) {
    const slug = (m[1] ?? m[2])
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<\/?[a-z][^>]*>/g, (tag, offset, whole) => (whole.includes('`') ? tag : ''))
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
      .trim()
      .replace(/ /g, '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    ids.add(n ? `${slug}-${n}` : slug);
  }
  for (const m of prose.matchAll(/<[a-z]+\s[^>]*?(?:id|name)="([^"]+)"/g)) ids.add(m[1]);
  return ids;
}

/** The scripts a command line runs: `{ filter, script, dir, recursive }`, one per `pnpm` or `--filter`. */
export function pnpmCalls(code, { bareFilter = false } = {}) {
  const calls = [];
  let dir = null;
  for (const m of code.replace(/\\\n\s*/g, ' ').matchAll(/(?:^|&&|\|\||[;|\n(])([^\n&|;()#]*)/g)) {
    const words = m[1].trim().split(/\s+/);
    if (words[0] === 'cd') dir = words[1];
    while (words[0] === '$' || /^[A-Z_][A-Z0-9_]*=/.test(words[0] ?? '')) words.shift();
    if (words[0] === 'pnpm') words.shift();
    else if (!(bareFilter && words[0] === '--filter')) continue;
    const call = { filter: null, script: null, dir, recursive: false };
    while (words[0]?.startsWith('-')) {
      const flag = words.shift();
      if (flag === '--filter' || flag === '-F') call.filter = words.shift();
      else if (flag.startsWith('--filter=')) call.filter = flag.slice(9);
      else if (flag === '-r' || flag === '--recursive') call.recursive = true;
      else if (flag === '-C' || flag === '--dir') call.dir = words.shift();
    }
    const ran = words[0] === 'run';
    if (ran) words.shift();
    while (ran && words[0]?.startsWith('-')) words.shift();
    if (call.filter) call.filter = call.filter.replace(/^['"]|['"]$/g, '');
    const script = words[0]?.replace(/[.,'"]+$/, '');
    if (script && /^[a-z][\w:.-]*$/.test(script) && (ran || !PNPM_COMMANDS.has(script))) {
      // `pnpm test:` before a placeholder names a family of scripts, not one.
      if (!script.endsWith(':')) call.script = script;
    }
    if (call.script || call.filter) calls.push(call);
  }
  return calls;
}

/**
 * Every fault, as `{ file, line, message }`.
 *
 * `files` are the repository's, relative to its root; `read` gives one's text and `ignored` says which
 * of some missing paths git ignores. Passed in so a test can hand over a small tree.
 */
export function checkDocs({ files, read, ignored = () => new Set(), allowed = ALLOWED_PATHS }) {
  const tracked = new Set(files);
  const folders = new Set(['.']);
  for (const file of files) for (let d = dirname(file); d !== '.'; d = dirname(d)) folders.add(d);
  const clean = (path) => normalize(path).replace(/\/$/, '');
  const exists = (path) => tracked.has(clean(path)) || folders.has(clean(path));

  const packages = new Map();
  const packageAt = new Map();
  for (const file of files) {
    if (!/(^|\/)package\.json$/.test(file)) continue;
    const { name, scripts = {} } = JSON.parse(read(file));
    packageAt.set(dirname(file), scripts);
    if (name) packages.set(name, scripts);
  }
  const packageOf = (file) => {
    let d = dirname(file);
    while (d !== '.' && !packageAt.has(d)) d = dirname(d);
    return d;
  };

  const faults = [];
  const missing = [];
  const texts = new Map();
  const textOf = (file) => texts.get(file) ?? texts.set(file, read(file)).get(file);
  const report = (file, index, message) =>
    faults.push({ file, line: textOf(file).slice(0, index).split('\n').length, message });

  const anchors = new Map();
  const hasAnchor = (file, id) => {
    if (!anchors.has(file)) anchors.set(file, anchorsIn(textOf(file)));
    return anchors.get(file).has(id);
  };
  const hasScript = (scripts, name) => Object.hasOwn(scripts ?? {}, name);
  const links = new Map();
  // What a page's links and code spans already failed on, so a citation inside one is said once.
  const named = new Map();
  const note = (file, path) => named.set(file, [...(named.get(file) ?? []), path]);

  const folderOf = new Map();
  for (const d of packageAt.keys()) folderOf.set(JSON.parse(read(join(d, 'package.json'))).name, d);

  /** The packages a paragraph names, by name or by folder: what it says next is often about those. */
  const namedNear = (file, index) => {
    const text = textOf(file);
    const start = text.lastIndexOf('\n\n', index) + 1;
    const end = text.indexOf('\n\n', index);
    const paragraph = text.slice(start, end < 0 ? undefined : end);
    const names = [...paragraph.matchAll(/@we\/[\w-]+/g)].map((m) => folderOf.get(m[0]));
    const paths = codeSpans(paragraph).flatMap(({ text: path }) => [clean(path), clean(join('packages', path))]);
    return [...names, ...paths].filter((d) => packageAt.has(d));
  };

  function checkCommand(file, index, call) {
    const { filter, script, dir, recursive } = call;
    if (filter) {
      const name = filter.replace(/^\.{3}\^?|\^?\.{3}$/g, '');
      // A glob, a folder or a placeholder selects packages this cannot name.
      if (!/^(@[\w-]+\/)?[\w-]+$/.test(name)) return;
      if (!packages.has(name)) {
        // The package-name rule reports an unknown `@we/*` already.
        if (!name.startsWith('@we/')) report(file, index, `\`--filter ${name}\` names no workspace package`);
      } else if (script && filter === name && !hasScript(packages.get(name), script))
        report(file, index, `\`${name}\` has no \`${script}\` script`);
      return;
    }
    if (recursive) {
      if (![...packages.values()].some((scripts) => hasScript(scripts, script)))
        report(file, index, `no package has a \`${script}\` script`);
      return;
    }
    const own = packageAt.get(packageOf(file));
    const at = dir && [packageAt.get(clean(dir)), packageAt.get(clean(join(dirname(file), dir)))].filter(Boolean);
    // A folder outside the repository, or one built from a variable.
    if (dir && !at.length) return;
    const near = namedNear(file, index).map((d) => packageAt.get(d));
    if (![packageAt.get('.'), own, ...(at || []), ...near].some((scripts) => hasScript(scripts, script)))
      report(file, index, `\`pnpm ${script}\` is not a script in the root package.json or this page's package`);
  }

  // Every ending of every path, so `kernels/dockLayout.ts` is found wherever its folder is.
  const endings = new Set();
  for (const path of [...files, ...folders])
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1)) endings.add(path.slice(at + 1));

  function checkPath(file, index, token) {
    const path = token.replace(/(:\d+(-\d+)?|#[\w-]*)$/, '');
    if (!/^(\.{1,2}\/)*[\w@.-]+(\/[\w@.+-]+)*\/?$/.test(path) || !path.includes('/')) return;
    if (/^(@[\w-]+|\.{3})\//.test(path) || /(^|\/)My[A-Z]/.test(path) || RECORD.test(file)) return;
    // `./board` is a route; a folder beside the page is written with its closing slash.
    if (/^\.{1,2}\//.test(path) && !FILE.test(path) && !path.endsWith('/')) return;
    if (allowed.some((prefix) => path.startsWith(prefix))) return;
    const own = packageOf(file);
    const bases = ['.', dirname(file), own, ...namedNear(file, index)];
    if (bases.some((base) => exists(join(base, path)))) return;
    const [first, ...rest] = path.split('/');
    // `backend-shared/src/…`: a package by its name without the scope.
    const named = folderOf.get(`@we/${first}`);
    if (named && exists(join(named, ...rest))) return;
    // A path is often given from the folder under discussion (`kernels/dockLayout.ts`), so one that
    // ends a real path is right. Except `src/…` and `tests/…` on a package's own page: every package
    // has those, so another's would hide a file this one has lost.
    const ending = clean(path);
    if (endings.has(ending)) {
      if (own === '.' || !/^(src|tests)$/.test(first)) return;
      if ([...files, ...folders].some((f) => f.startsWith(`${own}/`) && f.endsWith(`/${ending}`))) return;
    }
    if (!FILE.test(path) && !bases.some((base) => folders.has(clean(join(base, first))))) return;
    note(file, path);
    missing.push({ file, index, path, candidates: bases.map((base) => clean(join(base, path))) });
  }

  for (const file of files.filter((f) => f.endsWith('.md'))) {
    const text = textOf(file);
    const { fences, prose } = splitFences(text);

    links.set(file, []);
    for (const { index, target } of linksIn(prose)) {
      if (/^([a-z][a-z+.-]*:|\/\/)/i.test(target)) continue;
      const [raw, id] = target.split('#');
      const path = decodeURIComponent(raw.split('?')[0]);
      const to = path ? clean(path.startsWith('/') ? path.slice(1) : join(dirname(file), path)) : file;
      if (!exists(to)) {
        note(file, to);
        report(file, index, `link to \`${target}\`, which is not in the repository`);
      } else {
        links.get(file).push(to, join(to, 'README.md'));
        if (id && to.endsWith('.md') && !hasAnchor(to, decodeURIComponent(id)))
          report(file, index, `link to \`${target}\`, but ${to} has no heading with that anchor`);
      }
    }

    for (const { index, text: code } of codeSpans(prose)) {
      checkPath(file, index, code);
      for (const call of pnpmCalls(code, { bareFilter: true })) checkCommand(file, index, call);
    }
    for (const { lang, start, body } of fences) {
      if (!/^(|sh|bash|shell|console|zsh)$/.test(lang)) continue;
      for (const call of pnpmCalls(body)) {
        const at = body.indexOf(call.script ?? call.filter, body.indexOf('pnpm'));
        checkCommand(file, start + Math.max(at, 0), call);
      }
    }

    for (const m of text.matchAll(/(?<![\w/])@we\/([a-z0-9]+(?:-[a-z0-9]+)*)(?![\w*<{…-])/g))
      if (!packages.has(m[0]) && !ALLOWED_PACKAGES.has(m[0]))
        report(file, m.index, `\`${m[0]}\` is not a workspace package`);
  }

  for (const file of files.filter((f) => f.endsWith('.md') || SOURCE.test(f))) {
    const text = textOf(file);
    for (const m of text.matchAll(/(?<![\w/.@~-])(?:\.\.\/)*notes\/[\w-]+/g))
      if (!exists(m[0]) && !exists(join(dirname(file), m[0])))
        report(file, m.index, `\`${m[0]}\` points into working notes, which are not in this repository`);
    for (const m of text.matchAll(/(?<![\w/.@~-])(?:[\w.-]+\/)*docs\/[\w./-]+\.md\b/g)) {
      const bases = ['.', dirname(file), packageOf(file)];
      if (bases.some((base) => exists(join(base, m[0])))) continue;
      if (allowed.some((prefix) => m[0].startsWith(prefix))) continue;
      if (named.get(file)?.some((path) => path.endsWith(m[0]))) continue;
      report(file, m.index, `cites \`${m[0]}\`, which does not exist`);
    }
  }

  const isIgnored = ignored(missing.flatMap((x) => x.candidates));
  for (const { file, index, path, candidates } of missing)
    if (!candidates.some((candidate) => isIgnored.has(candidate)))
      report(file, index, `\`${path}\` does not exist from the root, this folder or its package`);

  const index = 'docs/README.md';
  if (tracked.has(index)) {
    const reached = new Set([index]);
    for (const page of reached)
      for (const to of links.get(page) ?? []) if (to.startsWith('docs/') && links.has(to)) reached.add(to);
    for (const page of links.keys())
      if (page.startsWith('docs/') && !reached.has(page))
        report(page, 0, `no chain of links from ${index} reaches this page; link it there or from its folder's README`);
  }

  return faults.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

function main(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  // New files too, so a page counts before it is staged; deleted ones are still listed, so ask the disk.
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter((file) => file && statSync(join(root, file), { throwIfNoEntry: false })?.isFile());
  // With and without a closing slash: a pattern such as `dist/` matches a folder only, and git cannot
  // tell that a path which is not there would be one.
  const ignored = (paths) => {
    const input = paths.filter((path) => !path.startsWith('..')).flatMap((path) => [path, `${path}/`]);
    const { stdout } = spawnSync('git', ['check-ignore', '--no-index', '-z', '--stdin'], {
      cwd: root,
      input: input.join('\0'),
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    });
    return new Set(stdout.split('\0').map((path) => path.replace(/\/$/, '')));
  };
  // This check's own test is made of faults.
  const checked = files.filter((file) => file !== 'scripts/check-docs.test.mjs');
  const faults = checkDocs({ files: checked, read: (file) => readFileSync(join(root, file), 'utf8'), ignored });

  if (!faults.length) {
    console.log(`check:docs: ${checked.filter((f) => f.endsWith('.md')).length} pages, every reference resolves.`);
    return;
  }
  let last = null;
  for (const { file, line, message } of faults) {
    if (file !== last) console.error(`\n${file}`);
    last = file;
    console.error(`  ${line}: ${message}`);
  }
  console.error(`\ncheck:docs: ${faults.length} reference(s) to something that does not exist.`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main(resolve(import.meta.dirname, '..'));
