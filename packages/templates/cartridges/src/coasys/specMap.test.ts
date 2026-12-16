/**
 * The spec map's data. A name the map cannot resolve is dropped rather than drawn, a line naming a card
 * that is not there simply has no line, so these hold the families and the proposal to naming only
 * what exists, the layout to never putting two cards in one place, and the proposal to its own claims:
 * every core spec is implemented from both sides, and every neutral spec is used from below.
 */
import { describe, expect, it } from 'vitest';

import { CARD_EXAMPLES, EXAMPLE_WIDTH, SPEC_EXAMPLES } from './specExamples.ts';
import { SPEC_FAMILIES } from './specFamilies.ts';
import { keptLines, MAP, specMapPage } from './specMap.ts';
import { PROPOSED_ARRANGEMENT, PROPOSED_CARDS, PROPOSED_LINES } from './specProposal.ts';
import { readTopic, TOPICS } from './specTopics.ts';

describe('the spec map', () => {
  it('draws the map only while developer tools are on, however the page was opened', () => {
    const [gate, ...rest] = specMapPage.children ?? [];
    expect(rest).toEqual([]);
    expect(gate).toMatchObject({ type: '$if', props: { condition: { $: 'weApp.session.devTools' } } });
    const { then, else: otherwise } = (gate as { props: { then: unknown; else: unknown } }).props;
    expect(JSON.stringify(then)).toContain('"type":"GraphView"');
    expect(JSON.stringify(otherwise)).not.toContain('"type":"GraphView"');
  });

  it('resolves every dependency, overlap and standard a family names', () => {
    const keys = new Set(SPEC_FAMILIES.flatMap((f) => f.specs.map((s) => `${f.id}:${s.id}`)));
    const problems: string[] = [];
    for (const family of SPEC_FAMILIES) {
      const standards = new Set(family.standards.map((s) => s.id));
      for (const spec of family.specs) {
        const at = `${family.id}:${spec.id}`;
        if (!family.layers.some((l) => l.id === spec.layer)) problems.push(`${at}: no layer ${spec.layer}`);
        for (const id of spec.buildsOn) if (!keys.has(`${family.id}:${id}`)) problems.push(`${at} builds on ${id}`);
        for (const id of spec.reuses) if (!standards.has(id)) problems.push(`${at} reuses ${id}`);
        for (const o of spec.overlaps ?? []) if (!keys.has(o.spec)) problems.push(`${at} overlaps ${o.spec}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('gives examples only to specs there are, every JSON example parses, and none runs past the panel', () => {
    const specs = new Set(SPEC_FAMILIES.flatMap((f) => f.specs.map((s) => `${f.id}:${s.id}`)));
    expect(Object.keys(SPEC_EXAMPLES).filter((key) => !specs.has(key))).toEqual([]);
    const cards = new Set(MAP.nodes.map((n) => n.id as string));
    expect(Object.keys(CARD_EXAMPLES).filter((key) => !cards.has(key))).toEqual([]);
    const all = Object.entries({ ...SPEC_EXAMPLES, ...CARD_EXAMPLES });
    const broken: string[] = [];
    for (const [key, examples] of all)
      for (const example of examples) {
        if (example.language !== 'json') continue;
        // A member on its own ("requires": …) is shown as it sits in a template; read it inside an object.
        const code = example.code.trim().startsWith('"') ? `{${example.code}}` : example.code;
        try {
          JSON.parse(code);
        } catch {
          broken.push(`${key}: ${example.label}`);
        }
      }
    expect(broken).toEqual([]);
    const wide = all.flatMap(([key, examples]) =>
      examples.flatMap((example) =>
        example.code
          .split('\n')
          .filter((line) => line.length > EXAMPLE_WIDTH)
          .map((line) => `${key}: ${line.trim()}`),
      ),
    );
    expect(wide).toEqual([]);
  });

  const ids = new Set(MAP.nodes.map((n) => n.id as string));
  const dataOf = (id: string) => MAP.nodes.find((n) => n.id === id)?.data as Record<string, unknown>;

  it('gives every card a key of its own and a place of its own', () => {
    const keys = MAP.nodes.map((n) => n.id as string);
    expect(new Set(keys).size).toBe(keys.length);
    const places = MAP.nodes.map((n) => {
      const data = n.data as { x: number; y: number };
      return `${data.x},${data.y}`;
    });
    expect(new Set(places).size).toBe(places.length);
  });

  // The Coasys family has a cycle (02 → 04 → 05 → 02). A spec that builds on it kept no line to it:
  // each of the three reaches the other two, so each line looked implied by another.
  it('keeps a line to each spec of a cycle a spec builds on, and drops only the ones another implies', () => {
    const to = (from: string) =>
      MAP.edges
        .filter((e) => e.source === `p:coasys:${from}` && e.type === 'builds-on')
        .map((e) => (e.target as string).replace('p:coasys:', ''))
        .sort();
    // Scheme Resolvers builds on all three members of the cycle.
    expect(to('08')).toEqual(['02', '04', '05']);
    // Agent Keys: 04 and 05 are in the cycle; 01 is reached through both of them.
    expect(to('03')).toEqual(['04', '05']);
    // 05 and 04 are in the cycle and both build on 01. 05's line to it goes through 02 → 04 → 01, and
    // 04's stays: its only other way to 01 was back round through 05's.
    expect(to('05')).toEqual(['02']);
    expect(to('04')).toEqual(['01', '05']);
  });

  it('keeps a line out of a cycle whose only other way round comes back to the spec', () => {
    const family = {
      specs: [
        { id: 'a', buildsOn: ['b', 'c'] },
        { id: 'b', buildsOn: ['a'] },
        { id: 'c', buildsOn: [] },
      ],
    } as never;
    expect(Object.fromEntries(keptLines(family))).toEqual({ a: ['b', 'c'], b: ['a'], c: [] });
  });

  it('draws every line between two cards it has', () => {
    const dangling = MAP.edges.filter((e) => !ids.has(e.source as string) || !ids.has(e.target as string));
    expect(dangling).toEqual([]);
  });

  it('names only cards it has, and specs that exist today', () => {
    const named = [
      ...PROPOSED_ARRANGEMENT.flat().flatMap((g) => g.rows.flat()),
      ...PROPOSED_LINES.flatMap((l) => [l.from, l.to]),
    ];
    expect(named.filter((key) => !ids.has(key))).toEqual([]);
    const specs = new Set(SPEC_FAMILIES.flatMap((f) => f.specs.map((s) => `${f.id}:${s.id}`)));
    expect(PROPOSED_CARDS.filter((c) => c.today && !specs.has(c.today)).map((c) => c.key)).toEqual([]);
    expect(PROPOSED_CARDS.filter((c) => !ids.has(c.key)).map((c) => c.key)).toEqual([]);
  });

  it("places every spec of every family: a family's spec the proposal does not name is not dropped", () => {
    const placed = new Set(
      [...MAP.nodes.map((n) => n.id as string)].flatMap((id) => {
        const card = PROPOSED_CARDS.find((c) => c.key === id);
        return [card?.today, id.replace(/^p:/, '')].filter(Boolean) as string[];
      }),
    );
    const missing = SPEC_FAMILIES.flatMap((f) => f.specs.map((s) => `${f.id}:${s.id}`)).filter((k) => !placed.has(k));
    expect(missing).toEqual([]);
  });

  it('opens an entry in the panel for every card and line', () => {
    const keys = new Set(MAP.entries.map((e) => e.key));
    const missing = [
      ...MAP.nodes.filter((n) => n.type !== 'group').map((n) => n.id as string),
      ...MAP.edges.map((e) => (e.data as { key: string }).key),
    ].filter((key) => !keys.has(key));
    expect(missing).toEqual([]);
  });

  it('has every core spec implemented from both WE and AD4M', () => {
    const side = (group: string) => (group.startsWith('we') ? 'we' : group.startsWith('ad4m') ? 'ad4m' : '');
    const core = MAP.nodes.filter((n) => (n.data as { group?: string }).group === 'core');
    expect(core.length).toBeGreaterThan(0);
    const lacking = core.flatMap((card) => {
      const sides = new Set(
        MAP.edges
          .filter((e) => e.type === 'implements' && e.target === card.id)
          .map((e) => side(String(dataOf(e.source as string).group))),
      );
      return (['we', 'ad4m'] as const).filter((s) => !sides.has(s)).map((s) => `${String(card.id)}: nothing from ${s}`);
    });
    expect(lacking).toEqual([]);
  });

  it('has something lower down build on or implement every core and shared spec', () => {
    // A neutral spec nothing below uses or implements has no reason to be in the core or shared.
    const band = new Map(PROPOSED_ARRANGEMENT.flatMap((groups, index) => groups.map((g) => [g.id, index])));
    const bandOf = (id: unknown) => band.get(String(dataOf(id as string).group))!;
    const neutral = MAP.nodes.filter((n) => ['core', 'shared'].includes(String((n.data as { group?: string }).group)));
    expect(neutral.length).toBeGreaterThan(0);
    const unused = neutral
      .filter((card) => !MAP.edges.some((e) => e.target === card.id && bandOf(e.source) > bandOf(card.id)))
      .map((card) => String(card.id));
    expect(unused).toEqual([]);
  });

  it('points every line up, but the one across from WE to AD4M, and one closing a cycle', () => {
    const y = (id: unknown) => dataOf(id as string).y as number;
    const next = (id: string) =>
      MAP.edges.filter((e) => e.type === 'builds-on' && e.source === id).map((e) => e.target as string);
    const reaches = (from: string, to: string, seen = new Set<string>()): boolean =>
      from === to || (!seen.has(from) && (seen.add(from), next(from).some((n) => reaches(n, to, seen))));
    const down = MAP.edges
      .filter((e) => e.type !== 'uses' && y(e.target) >= y(e.source))
      .filter((e) => !(e.type === 'builds-on' && reaches(e.target as string, e.source as string)))
      .map((e) => `${String(e.source)} → ${String(e.target)}`);
    expect(down).toEqual([]);
  });

  describe('topics', () => {
    it('each has a key no card or line has, and its own', () => {
      const keys = TOPICS.map((t) => t.key);
      expect(new Set(keys).size).toBe(keys.length);
      const others = MAP.entries.filter((e) => e.kind !== 'topic').map((e) => e.key);
      expect(keys.filter((key) => others.includes(key))).toEqual([]);
    });

    it('is about cards the map has, and keeps them whole when pressed', () => {
      for (const topic of TOPICS) {
        expect(topic.about.length).toBeGreaterThan(0);
        expect(topic.about.filter((key) => !ids.has(key))).toEqual([]);
        const lit = MAP.nodes
          .filter((n) => String((n.data as { near?: string }).near).includes(`|${topic.key}|`))
          .map((n) => n.id);
        expect(lit.sort()).toEqual([...topic.about].sort());
      }
    });

    it('opens a document with a title, prose, and JSON that parses', () => {
      for (const topic of TOPICS) {
        expect(MAP.entries.find((e) => e.key === topic.key)?.title).toBe(topic.title);
        expect(topic.title).not.toBe('');
        expect(topic.blocks.some((b) => b.kind === 'text')).toBe(true);
        for (const block of topic.blocks)
          if (block.kind === 'code' && block.language === 'json') expect(() => JSON.parse(block.code)).not.toThrow();
      }
    });

    it('reads prose and code apart, and refuses a document without its title or with a fence left open', () => {
      expect(readTopic('# T\n\nSome *prose*.\n\n```json\n{}\n```\n\nMore.')).toEqual({
        title: 'T',
        blocks: [
          { kind: 'text', markdown: 'Some *prose*.' },
          { kind: 'code', language: 'json', code: '{}' },
          { kind: 'text', markdown: 'More.' },
        ],
      });
      expect(() => readTopic('No title')).toThrow();
      expect(() => readTopic('# T\n```json\n{}')).toThrow();
    });
  });
});
