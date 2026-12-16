/**
 * The chart mounts, draws its scene, and turns presses, keys and the wheel into handlers and the
 * clock's view. Geometry is the engine's and is tested there; these check the wiring.
 */
import { ClockRegistry } from '@we/clock';
import type { Datum, VisSpec } from '@we/vis-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VisChart } from './VisChart.solid';
import type { VisChartProps } from './VisChart.types';

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

function mount(props: VisChartProps) {
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <VisChart {...props} />, host);
  return host;
}

const bars: VisSpec = {
  width: 300,
  height: 200,
  mark: 'bar',
  encoding: { x: { field: 'day', type: 'nominal' }, y: { field: 'n', type: 'quantitative' } },
};
const rows: Datum[] = [
  { day: 'Mon', n: 3 },
  { day: 'Tue', n: 5 },
];

const press = (el: Element, init: PointerEventInit = {}) => {
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...init }));
  el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, ...init }));
};

describe('VisChart', () => {
  it('draws the scene in SVG, with colours resolved to theme roles', () => {
    const host = mount({ spec: bars, data: rows });
    const rects = host.querySelectorAll('rect[data-mark]');
    expect(rects).toHaveLength(2);
    expect(rects[0].getAttribute('fill')).toBe('var(--we-role-accent)');
    expect(rects[0].querySelector('title')?.textContent).toBe('day: Mon, n: 3');
  });

  it('carries a text alternative: a summary and a table', () => {
    const host = mount({ spec: { ...bars, description: 'Posts per day' }, data: rows });
    const figure = host.querySelector('[role="figure"]');
    expect(figure?.getAttribute('aria-label')).toBe('Posts per day (2 in layer-0).');
    const cells = [...host.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells).toEqual(['Mon', '3', 'Tue', '5']);
  });

  it('calls onSelect with the pressed datum, and with null when cleared', () => {
    const onSelect = vi.fn();
    const host = mount({ spec: bars, data: rows, onSelect });
    press(host.querySelectorAll('rect[data-mark]')[1]);
    expect(onSelect).toHaveBeenLastCalledWith({ day: 'Tue', n: 5 });
    // The other bar of the layer fades; the selected one is ringed.
    expect(host.querySelectorAll('rect[data-mark]')[0].getAttribute('opacity')).toBe('0.45');
    press(host.querySelector('svg') as Element);
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('selects with the keyboard', () => {
    const onSelect = vi.fn();
    const host = mount({ spec: bars, data: rows, onSelect });
    const figure = host.querySelector('[role="figure"]') as HTMLElement;
    figure.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    figure.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    figure.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onSelect).toHaveBeenLastCalledWith({ day: 'Tue', n: 5 });
  });

  it('places its children at the slots', () => {
    const host = mount({
      spec: {
        width: 200,
        height: 200,
        slots: [{ at: 'center' }],
        mark: { type: 'arc', innerRadius: '50%' },
        encoding: { theta: { field: 'n', type: 'quantitative' } },
      },
      data: rows,
      children: <span class="centre">hub</span>,
    });
    const slot = host.querySelector('.we-vis-slot') as HTMLElement;
    expect(slot.querySelector('.centre')?.textContent).toBe('hub');
    expect(slot.style.left).toBe('100px');
    expect(slot.style.transform).toBe('translate(-50%, -50%)');
  });

  it('draws a polar chart with no size as a square, with no minimum height', () => {
    const ring = mount({
      spec: { mark: { type: 'arc', innerRadius: '50%' }, encoding: { theta: { field: 'n', type: 'quantitative' } } },
      data: rows,
    });
    const box = (ring.querySelector('.we-vis') as HTMLElement).style;
    expect(box.aspectRatio).toMatch(/^1( \/ 1)?$/);
    expect(box.minHeight).toBe('');
    dispose?.();
    const chart = mount({ spec: { ...bars, width: undefined, height: undefined }, data: rows });
    const cartesian = (chart.querySelector('.we-vis') as HTMLElement).style;
    expect(cartesian.aspectRatio).toBe('');
    expect(cartesian.minHeight).toBe('120px');
  });

  it('opens at time.view, and applies it again only when it changes', () => {
    const clocks = new ClockRegistry({ now: () => 0, frame: () => () => undefined });
    const clock = clocks.get('tale');
    const spec = (from: string, to: string): VisSpec => ({
      width: 400,
      height: 100,
      time: { clock: 'tale', view: { from, to } },
      mark: 'point',
      encoding: { x: { field: 'at', type: 'temporal' } },
    });
    const [current, setCurrent] = createSignal(spec('2026-01-01', '2027-01-01'));
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(() => <VisChart spec={current()} data={[{ at: '2026-07-01' }]} clocks={clocks} />, host);
    expect(clock.get().viewFrom).toBe(Date.UTC(2026, 0, 1));
    // A drag moves the view; the same range handed again (a redraw) leaves it where the drag put it.
    clock.setView(Date.UTC(2026, 3, 1), Date.UTC(2027, 3, 1));
    setCurrent(spec('2026-01-01', '2027-01-01'));
    expect(clock.get().viewFrom).toBe(Date.UTC(2026, 3, 1));
    // A different range is applied.
    setCurrent(spec('2020-01-01', '2021-01-01'));
    expect(clock.get().viewFrom).toBe(Date.UTC(2020, 0, 1));
  });

  it('tells the clock its span only when the span changes', () => {
    const clocks = new ClockRegistry({ now: () => 0, frame: () => () => undefined });
    const clock = clocks.get('tale');
    const spec: VisSpec = {
      width: 400,
      height: 100,
      time: { clock: 'tale' },
      mark: 'point',
      encoding: { x: { field: 'at', type: 'temporal' } },
    };
    const [data, setData] = createSignal<Datum[]>([{ at: '2026-01-01' }, { at: '2026-06-01' }]);
    const host = document.createElement('div');
    document.body.append(host);
    dispose = render(() => <VisChart spec={spec} data={data()} clocks={clocks} />, host);
    const first = clock.get().from as number;
    expect(first).toBeLessThanOrEqual(Date.UTC(2026, 0, 1));
    const changes: string[] = [];
    clock.subscribe((_s, cause) => changes.push(cause));
    // New rows covering the same span: the clock hears nothing (data that reads the clock would loop).
    setData([{ at: '2026-01-01' }, { at: '2026-03-01' }, { at: '2026-06-01' }]);
    expect(changes).toEqual([]);
    setData([{ at: '2025-01-01' }, { at: '2026-06-01' }]);
    expect(changes).toEqual(['change']);
    expect(clock.get().from as number).toBeLessThan(first);
    dispose?.();
    dispose = undefined;
    expect(clock.get().from).toBe(null);
  });

  it('follows a clock’s range in view, and pans it', () => {
    const frames: (() => void)[] = [];
    const clocks = new ClockRegistry({ now: () => 0, frame: (cb) => (frames.push(cb), () => undefined) });
    const clock = clocks.get('main');
    const from = Date.UTC(2026, 0, 1);
    const to = Date.UTC(2027, 0, 1);
    clock.setView(from, to);
    const host = mount({
      spec: {
        width: 400,
        height: 100,
        padding: 0,
        time: { clock: 'main' },
        mark: 'point',
        encoding: { x: { field: 'at', type: 'temporal' } },
      },
      data: [{ at: '2026-07-01' }],
      clocks,
    });
    const point = host.querySelector('circle[data-mark]') as SVGCircleElement;
    expect(Number(point.getAttribute('cx'))).toBeCloseTo(198, -1);
    clock.setView(Date.UTC(2026, 6, 1), Date.UTC(2027, 6, 1));
    expect(Number((host.querySelector('circle[data-mark]') as SVGCircleElement).getAttribute('cx'))).toBeCloseTo(0, 0);
    // Shift+arrow pans the clock's view by a fifth.
    const figure = host.querySelector('[role="figure"]') as HTMLElement;
    figure.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    const state = clock.get();
    expect(state.viewFrom).toBeGreaterThan(Date.UTC(2026, 6, 1));
    expect((state.viewTo as number) - (state.viewFrom as number)).toBeCloseTo(
      Date.UTC(2027, 6, 1) - Date.UTC(2026, 6, 1),
      -3,
    );
    // The chart's data reaches into the clock's range.
    expect(clock.get().from).toBe(Date.parse('2026-07-01'));
  });

  it('switches to a canvas past the mark threshold', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ x: i, y: i }));
    const host = mount({
      spec: {
        width: 200,
        height: 200,
        mark: 'point',
        encoding: { x: { field: 'x', type: 'quantitative' }, y: { field: 'y', type: 'quantitative' } },
      },
      data: many,
      canvasAbove: 20,
    });
    expect(host.querySelector('canvas')).not.toBeNull();
    expect(host.querySelector('svg')).toBeNull();
  });
});
