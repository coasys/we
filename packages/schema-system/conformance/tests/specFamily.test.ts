/**
 * `docs/spec/family.json` is the family as data — what a map of it is drawn from — and the prose it
 * restates is the README's table of specs and each spec's own "Reuses" section. Two copies of one
 * thing drift apart unless something holds them together, so this does:
 *
 * - every row of the README's table is a spec here, with the same title, layer, file, status and
 *   summary, and there is no spec here the table lacks;
 * - a spec's `reuses` names exactly the standards its "Reuses" section links to, and every spec of the
 *   family that section links to is among its `buildsOn`;
 * - a spec builds only on specs its own files link to, never in a cycle, and never on a layer the
 *   README says it must not depend on: the data core on nothing above it, the interface on the shared
 *   centre (the data core and behaviour) and nothing else;
 * - each spec says what it takes from every spec it builds on (`takes`), and of no other.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const SPEC = join(ROOT, 'docs', 'spec');

interface Spec {
  id: string;
  title: string;
  layer: string;
  file: string;
  status: string;
  summary: string;
  buildsOn: string[];
  takes?: Record<string, string>;
  reuses: string[];
}
interface Family {
  layers: { id: string; label: string; description: string }[];
  specs: Spec[];
  standards: { id: string; title: string; urls: string[] }[];
}

const family = JSON.parse(readFileSync(join(SPEC, 'family.json'), 'utf8')) as Family;
const byId = new Map(family.specs.map((s) => [s.id, s]));
const standardIds = new Set(family.standards.map((s) => s.id));
/** A spec's directory: the one its `file` is in. */
const dirOf = (spec: Spec) => spec.file.split('/')[0];
const specByDir = new Map(family.specs.map((s) => [dirOf(s), s]));

/** The README's table of specs, one entry per row. */
function readmeRows() {
  const readme = readFileSync(join(SPEC, 'README.md'), 'utf8');
  const table = readme.split('## The specs')[1].split('\n## ')[0];
  return table
    .split('\n')
    .filter((line) => /^\| \[/.test(line))
    .map((line) => {
      const [, spec, layer, summary, status] = line.split('|').map((cell) => cell.trim());
      const [, title, file] = /^\[(.+)\]\((.+)\)$/.exec(spec) ?? [];
      return { title, file, layer, summary, status };
    });
}

/** The links in a spec's "Reuses" section, or null where it has none. */
function reusesLinks(spec: Spec): string[] | null {
  const text = readFileSync(join(SPEC, spec.file), 'utf8');
  const start = text.indexOf('**Reuses:**');
  if (start === -1) return null;
  const end = text.indexOf('**Restricts', start);
  const section = text.slice(start, end === -1 ? undefined : end);
  return [...section.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
}

/** The family's specs that any file in a spec's directory links to. */
function linkedSpecs(spec: Spec): Set<string> {
  const out = new Set<string>();
  const dir = join(SPEC, dirOf(spec));
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
    for (const m of readFileSync(join(dir, name), 'utf8').matchAll(/\]\(\.\.\/([a-z-]+)\//g)) {
      const linked = specByDir.get(m[1]);
      if (linked && linked !== spec) out.add(linked.id);
    }
  }
  return out;
}

/** A link in a "Reuses" section to another spec of the family, as that spec's id. */
const familyLink = (href: string) => (href.startsWith('../') ? specByDir.get(href.split('/')[1])?.id : undefined);

describe('docs/spec/family.json', () => {
  it('lists every spec in the README table, as the table describes it, and no other', () => {
    const rows = readmeRows();
    expect(rows.length).toBeGreaterThan(0);
    const fromJson = family.specs.map(({ title, file, layer, summary, status }) => ({
      title,
      file,
      layer,
      summary,
      status,
    }));
    expect(fromJson).toEqual(expect.arrayContaining(rows));
    expect(rows).toEqual(expect.arrayContaining(fromJson));
  });

  it('names files that exist, layers it declares, and standards it lists', () => {
    const layers = new Set(family.layers.map((l) => l.id));
    for (const spec of family.specs) {
      expect(existsSync(join(SPEC, spec.file)), spec.file).toBe(true);
      expect(layers.has(spec.layer), `${spec.id}: layer ${spec.layer}`).toBe(true);
      for (const id of spec.reuses) expect(standardIds.has(id), `${spec.id} reuses ${id}`).toBe(true);
      for (const id of spec.buildsOn) expect(byId.has(id), `${spec.id} builds on ${id}`).toBe(true);
    }
    const used = new Set(family.specs.flatMap((s) => s.reuses));
    for (const standard of family.standards)
      expect(used.has(standard.id), `${standard.id} is reused by nothing`).toBe(true);
  });

  it("reuses exactly the standards each spec's Reuses section links to", () => {
    let checked = 0;
    for (const spec of family.specs) {
      const links = reusesLinks(spec);
      if (!links) continue;
      checked++;
      const external = links.filter((href) => /^https?:/.test(href));
      const cited = new Set(
        family.standards.filter((s) => s.urls.some((url) => external.includes(url))).map((s) => s.id),
      );
      const unknown = external.filter((href) => !family.standards.some((s) => s.urls.includes(href)));
      expect(unknown, `${spec.id}: standards linked from Reuses but not in family.json`).toEqual([]);
      expect([...spec.reuses].sort(), `${spec.id}: reuses`).toEqual([...cited].sort());
      const builtOn = links.map(familyLink).filter((id): id is string => !!id);
      for (const id of builtOn) expect(spec.buildsOn, `${spec.id}: Reuses links ${id}`).toContain(id);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('builds only on specs its own files cite', () => {
    for (const spec of family.specs) {
      const linked = linkedSpecs(spec);
      for (const id of spec.buildsOn)
        expect(linked.has(id), `${spec.id} builds on ${id} but never links to it`).toBe(true);
    }
  });

  it('says what each spec takes from every spec it builds on, and from no other', () => {
    for (const spec of family.specs) {
      const said = Object.keys(spec.takes ?? {}).sort();
      expect(said, `${spec.id}: takes`).toEqual([...spec.buildsOn].sort());
      for (const [id, note] of Object.entries(spec.takes ?? {}))
        expect(note.trim(), `${spec.id} takes from ${id}`).not.toBe('');
    }
  });

  it('has no cycle, and keeps the layering the README states', () => {
    const below: Record<string, string[]> = {
      'data core': ['data core'],
      behaviour: ['data core', 'behaviour'],
      interface: ['data core', 'behaviour', 'interface'],
    };
    for (const spec of family.specs) {
      for (const id of spec.buildsOn) {
        const layer = byId.get(id)!.layer;
        expect(below[spec.layer], `${spec.id} (${spec.layer}) builds on ${id} (${layer})`).toContain(layer);
      }
    }
    const visiting = new Set<string>();
    const done = new Set<string>();
    const visit = (id: string, path: string[]) => {
      if (done.has(id)) return;
      expect(visiting.has(id), `cycle: ${[...path, id].join(' → ')}`).toBe(false);
      visiting.add(id);
      for (const next of byId.get(id)!.buildsOn) visit(next, [...path, id]);
      visiting.delete(id);
      done.add(id);
    };
    for (const spec of family.specs) visit(spec.id, []);
  });
});
