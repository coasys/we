import { layout, validateSpec, type VisSpec } from '@we/vis-core';
import { describe, expect, it } from 'vitest';

import { VIS_CATALOG } from './catalog';
import { eventsTimeline, ringChart, sampleActivity, sampleRoadmap, sampleTimeline, seasonsWheel } from './fragments';
import { createVisModule, LIBRARY_PARTS } from './index';

const specOf = (node: { props?: Record<string, unknown> }) => node.props?.spec as VisSpec;

describe('the vis module', () => {
  it('contributes the chart, its parts and visProblems', () => {
    const component = () => null;
    const module = createVisModule(component);
    expect(module.manifest.id).toBe('vis');
    expect(module.contributes?.components?.VisChart).toBe(component);
    expect(Object.keys(module.contributes?.parts ?? {})).toEqual([
      'seasonsWheel',
      'eventsTimeline',
      'activityChart',
      'roadmap',
      ...Object.keys(LIBRARY_PARTS),
    ]);
    const fn = module.contributes?.functions?.find((f) => f.name === 'visProblems')?.fn as (o: {
      spec: unknown;
    }) => unknown[];
    expect(fn({ spec: { mark: 'geoshape' } })).toHaveLength(1);
  });

  it('ships parts whose specs the engine draws as written', () => {
    for (const part of [seasonsWheel, sampleTimeline, sampleActivity, sampleRoadmap]) {
      expect(validateSpec(specOf(part))).toEqual([]);
      const scene = layout(specOf(part), { width: 600, height: 300 });
      expect(scene.marks.filter((m) => m.role === 'data').length).toBeGreaterThan(0);
    }
  });

  it('keeps the catalogue’s examples drawable', () => {
    for (const plugin of VIS_CATALOG.plugins) {
      if (!plugin.example || !['mark', 'transform'].includes(plugin.category)) continue;
      const spec = JSON.parse(plugin.example) as VisSpec;
      expect(validateSpec({ mark: 'point', ...spec }), plugin.id).toEqual([]);
    }
  });

  it('names every mark the engine draws', () => {
    const marks = VIS_CATALOG.plugins.filter((p) => p.category === 'mark').map((p) => p.id);
    expect(marks.sort()).toEqual(['arc', 'area', 'bar', 'line', 'point', 'rect', 'rule', 'text']);
  });
});

describe('ringChart', () => {
  it('nests rings around a centre slot holding the centre node', () => {
    const node = ringChart({
      rings: [
        { name: 'outer', data: [{ k: 'a' }, { k: 'b' }], field: 'k', inner: '70%', outer: '100%' },
        { name: 'inner', data: [{ k: 'x' }], field: 'k', inner: '40%', outer: '68%', label: 'k' },
      ],
      centre: { type: 'we-text', children: ['hub'] },
    });
    expect(node.children).toEqual([{ type: 'we-text', children: ['hub'] }]);
    const scene = layout(specOf(node), { width: 200, height: 200 });
    expect(scene.slots[0].width).toBeCloseTo(96 * 0.4 * 2 * 0.92);
    expect(scene.marks.filter((m) => m.layer === 'inner-labels' && m.text === 'x')).toHaveLength(1);
  });

  it('draws spans of the circle against a domain', () => {
    const node = ringChart({
      rings: [
        {
          name: 'term',
          data: [{ from: '2027-01-01', to: '2027-07-02' }],
          field: 'from',
          to: 'to',
          domain: ['2027-01-01', '2028-01-01'],
          inner: 0,
          outer: '100%',
        },
      ],
    });
    const scene = layout(specOf(node), { width: 200, height: 200, resolveColour: (c) => c });
    const [arc] = scene.marks.filter((m) => m.layer === 'term');
    // About half the year, from twelve o'clock: the arc ends near six o'clock.
    expect(arc.d).toMatch(/^M100\.\d+,4A96,96 0 0 1 10\d\.\d+,19\d/);
  });
});

describe('eventsTimeline', () => {
  it('binds the time axis to the clock and draws now as an ordinary layer', () => {
    const node = eventsTimeline({
      clock: 'main',
      calendar: 'mementer',
      events: [{ at: '2026-06-01', lane: 'a', title: 'x' }],
      lived: '2020-01-01',
    });
    const spec = specOf(node);
    expect(spec.time).toEqual({ clock: 'main', calendar: 'mementer' });
    const now = Date.UTC(2026, 11, 13);
    const scene = layout(spec, { width: 600, height: 180, view: [Date.UTC(2026, 0, 1), Date.UTC(2027, 0, 1)], now });
    const rule = scene.marks.find((m) => m.layer === 'now');
    const lived = scene.marks.find((m) => m.layer === 'lived');
    expect(rule?.x1).toBeCloseTo((lived?.x ?? 0) + (lived?.width ?? 0));
    expect(rule?.x1).toBeGreaterThan(scene.plot.x + scene.plot.width * 0.9);
  });

  it('draws every library chart in the grammar as written', () => {
    const charts = (node: unknown): Record<string, unknown>[] => {
      if (!node || typeof node !== 'object') return [];
      const n = node as { type?: string; props?: { spec?: Record<string, unknown> }; children?: unknown[] };
      return [...(n.type === 'VisChart' && n.props?.spec ? [n.props.spec] : []), ...(n.children ?? []).flatMap(charts)];
    };
    expect(Object.keys(LIBRARY_PARTS)).toHaveLength(17);
    for (const [id, part] of Object.entries(LIBRARY_PARTS)) {
      const specs = charts(part.node);
      expect(specs.length, id).toBeGreaterThan(0);
      for (const spec of specs) expect(validateSpec(spec), id).toEqual([]);
    }
  });
});
