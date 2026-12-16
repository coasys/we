/**
 * `VisChart`: a visualisation spec drawn. The engine (`@we/vis-core`) lays the spec out to a scene;
 * this draws the scene — in SVG, or on a canvas past `canvasAbove` marks — and turns pointer and keys
 * into the template's handlers and the clock's view.
 *
 * Colours in the scene are names (a theme role, a palette position, CSS); they are resolved here by
 * the same rule the graph and the globe use, so `accent` on a chart is the accent on a card.
 *
 * A time axis bound to a clock reads the clock's range in view and writes it back: dragging pans it
 * and the wheel zooms it, so every other follower of that clock — a globe, a list, a scrubber —
 * moves with the chart and the chart with them. Without a clock the view is the chart's own.
 */
import { colorValueCss } from '@we/design-utils';
import { describe, isPolarSpec, layout, type Scene, type SceneMark, timeExtent, toTime } from '@we/vis-core';
import {
  children as resolveChildren,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Index,
  type JSX,
  Match,
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { cssColourReader, drawScene, hitScene } from './canvas';
import type { VisChartProps } from './VisChart.types';

const resolveColour = (name: string) => colorValueCss(name, 'accent');

const VISUALLY_HIDDEN: JSX.CSSProperties = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  'white-space': 'nowrap',
};

const DAY = 864e5;

/** The ranges a zoom may reach, from the spec or sensible ends: a minute to a thousand years. */
function clampSpan(from: number, to: number, min = 60_000, max = 1000 * 365 * DAY): [number, number] {
  const span = to - from;
  const mid = (from + to) / 2;
  const next = Math.min(max, Math.max(min, span));
  return next === span ? [from, to] : [mid - next / 2, mid + next / 2];
}

export function VisChart(props: VisChartProps) {
  let host!: HTMLDivElement;
  let canvas: HTMLCanvasElement | undefined;
  const id = createUniqueId();
  const [box, setBox] = createSignal({ width: 0, height: 0 });
  const [selected, setSelected] = createSignal<string | null>(null);
  const [focused, setFocused] = createSignal(-1);
  const [hovered, setHovered] = createSignal(-1);
  const [brush, setBrush] = createSignal<[number, number] | null>(null);
  const [localView, setLocalView] = createSignal<[number, number] | null>(null);
  const [clockView, setClockView] = createSignal<[number, number] | null>(null);
  // What `now` reads as in the spec's expressions: a now line moves on by itself, a minute at a time.
  const [now, setNow] = createSignal(Date.now());
  const ticking = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(ticking));

  const spec = () => props.spec ?? {};
  const clockName = () => props.clock ?? spec().time?.clock;
  const clock = createMemo(() => {
    const name = clockName();
    return name && props.clocks ? props.clocks.get(name) : undefined;
  });
  const interactive = () => !!spec().time && (spec().time?.interactive ?? true);

  // The clock's range in view (or its playing range when nothing narrowed it) follows the clock.
  // Each run subscribes to the clock it was given, and its cleanup lets that one go.
  createEffect(
    on(clock, (c) => {
      if (!c) return setClockView(null);
      const read = () => {
        const s = c.get();
        if (s.viewFrom !== null && s.viewTo !== null) setClockView([s.viewFrom, s.viewTo]);
        else if (s.from !== null && s.to !== null && s.to > s.from) setClockView([s.from, s.to]);
        else setClockView(null);
      };
      read();
      onCleanup(c.subscribe((_state, cause) => cause !== 'tick' && read()));
    }),
  );

  // The chart's data reaches into the clock's range, so a scrubber on the same clock covers it.
  // Compared by value and withdrawn only when the clock changes or the chart goes: data that reads
  // the clock (a stack as wide as the view) redraws on every clock change, and withdrawing and
  // re-adding the same span each time would be two more changes, and so on without end.
  const extent = createMemo(() => timeExtent(spec(), props.data, now()), null, {
    equals: (a, b) => (a === null ? b === null : b !== null && a[0] === b[0] && a[1] === b[1]),
  });
  let contributed: ReturnType<typeof clock>;
  createEffect(() => {
    const c = clock();
    if (contributed && contributed !== c) contributed.contribute(`vis:${id}`, null);
    contributed = c;
    c?.contribute(`vis:${id}`, extent());
  });
  onCleanup(() => contributed?.contribute(`vis:${id}`, null));

  const view = () => (clock() ? clockView() : localView()) ?? undefined;
  const setView = (from: number, to: number) => {
    const [a, b] = clampSpan(from, to, spec().time?.minSpan, spec().time?.maxSpan);
    const c = clock();
    if (c) c.setView(a, b);
    else setLocalView([a, b]);
  };

  // The range the spec asks to open at: applied when it changes, compared by content, so a redraw
  // that hands the same range again does not undo a drag.
  const asked = createMemo(
    () => {
      const v = spec().time?.view;
      if (!v) return null;
      const [from, to] = [toTime(v.from), toTime(v.to)];
      return Number.isFinite(from) && Number.isFinite(to) && to > from ? ([from, to] as const) : null;
    },
    null,
    { equals: (a, b) => a?.[0] === b?.[0] && a?.[1] === b?.[1] },
  );
  createEffect(
    on([asked, clock], ([range]) => {
      if (range) setView(range[0], range[1]);
    }),
  );

  const scene = createMemo<Scene>(() => {
    const { width, height } = box();
    return layout(spec(), {
      width: width || undefined,
      height: height || undefined,
      data: props.data,
      view: view(),
      resolveColour,
      now: now(),
    });
  });
  const text = createMemo(() => describe(spec(), props.data, now()));
  const selectable = createMemo(() =>
    scene()
      .marks.map((m, i) => (m.selectable && m.role === 'data' ? i : -1))
      .filter((i) => i >= 0),
  );
  /** A polar chart given no width or height: drawn as a square, as wide as its box. */
  const square = createMemo(() => !!props.spec && !props.spec.width && !props.spec.height && isPolarSpec(props.spec));
  const useCanvas = createMemo(() => scene().marks.length > (props.canvasAbove ?? 1500));
  const markId = (m: SceneMark) => `${m.layer}:${m.key ?? m.index}`;

  /** How a mark is drawn given the selection: the selected one ringed, its layer's others faded. */
  const emphasis = (m: SceneMark, i: number) => {
    const sel = selected();
    const base = m.opacity ?? 1;
    const ring =
      i === focused() || (sel !== null && m.role === 'data' && markId(m) === sel && m.selectable)
        ? resolveColour('focus')
        : null;
    const faded =
      sel !== null && m.role === 'data' && m.selectable && markId(m) !== sel && sel.startsWith(`${m.layer}:`);
    return {
      opacity: faded ? base * 0.45 : i === hovered() && m.opacity !== 0 ? Math.min(1, base + 0.15) : base,
      ring,
    };
  };

  onMount(() => {
    const measure = () => {
      const r = host.getBoundingClientRect();
      if (r.width && r.height) setBox({ width: r.width, height: r.height });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(host);
      onCleanup(() => ro.disconnect());
    }
    // The wheel zooms a time axis. Not passive, so the page does not scroll under the chart.
    const wheel = (e: WheelEvent) => {
      const s = scene();
      if (!interactive() || !s.timeDomain) return;
      e.preventDefault();
      const [from, to] = s.timeDomain;
      const x = pointerOf(e).x;
      const share = Math.min(1, Math.max(0, (x - s.plot.x) / s.plot.width));
      const factor = Math.exp(e.deltaY * 0.0015);
      const pivot = from + share * (to - from);
      const span = (to - from) * factor;
      setView(pivot - span * share, pivot - span * share + span);
    };
    host.addEventListener('wheel', wheel, { passive: false });
    onCleanup(() => host.removeEventListener('wheel', wheel));
  });

  // The canvas path draws whenever the scene or the emphasis changes.
  createEffect(() => {
    if (!useCanvas() || !canvas) return;
    const s = scene();
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    canvas.width = Math.round(s.width * dpr);
    canvas.height = Math.round(s.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colour = cssColourReader(host);
    const font = getComputedStyle(host).fontFamily || 'sans-serif';
    drawScene(ctx, s, colour, emphasis, font);
    colour.dispose();
  });

  const pointerOf = (e: { clientX: number; clientY: number }) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** The mark under the pointer: by element in SVG, by geometry on the canvas. */
  const markAt = (e: PointerEvent | MouseEvent): number => {
    if (useCanvas()) {
      const p = pointerOf(e);
      const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
      return hitScene(canvas?.getContext('2d') ?? null, scene(), p.x, p.y, dpr);
    }
    const el = (e.target as Element | null)?.closest?.('[data-mark]');
    return el ? Number(el.getAttribute('data-mark')) : -1;
  };

  const select = (i: number) => {
    const m = scene().marks[i];
    if (!m) {
      if (selected() !== null) {
        setSelected(null);
        props.onSelect?.(null);
      }
      return;
    }
    setSelected(markId(m));
    props.onSelect?.(m.datum);
  };

  // A drag pans a time axis; with shift (or on a chart with no time axis) it brushes when brushing is on.
  let drag: { x: number; domain: [number, number] | null; mode: 'pan' | 'brush'; moved: boolean } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = pointerOf(e);
    const s = scene();
    const inPlot =
      p.x >= s.plot.x && p.x <= s.plot.x + s.plot.width && p.y >= s.plot.y && p.y <= s.plot.y + s.plot.height;
    if (!inPlot || s.polar) return;
    const brushing = props.selection === 'interval' && (e.shiftKey || !interactive() || !s.timeDomain);
    if (!brushing && !(interactive() && s.timeDomain)) return;
    drag = { x: p.x, domain: s.timeDomain ?? null, mode: brushing ? 'brush' : 'pan', moved: false };
    host.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (drag) {
      const p = pointerOf(e);
      const dx = p.x - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.mode === 'pan' && drag.domain) {
        const [from, to] = drag.domain;
        const by = (-dx / scene().plot.width) * (to - from);
        setView(from + by, to + by);
      } else if (drag.mode === 'brush') {
        setBrush([Math.min(drag.x, p.x), Math.max(drag.x, p.x)]);
      }
      return;
    }
    const i = markAt(e);
    if (i !== hovered()) {
      setHovered(i);
      props.onHover?.(i >= 0 ? (scene().marks[i]?.datum ?? null) : null);
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (d?.moved) {
      if (d.mode === 'brush') finishBrush();
      return;
    }
    if (props.selection === 'none') return;
    if (brush()) {
      setBrush(null);
      props.onBrush?.(null);
    }
    select(markAt(e));
  };
  const onPointerLeave = () => {
    if (hovered() !== -1) {
      setHovered(-1);
      props.onHover?.(null);
    }
  };

  const finishBrush = () => {
    const b = brush();
    const s = scene();
    const x = s.scales.find((sc) => sc.channel === 'x');
    if (!b || !x) return;
    const invert = (px: number): unknown => {
      if (x.type === 'band' || x.type === 'point') {
        const share = (px - x.range[0]) / (x.range[1] - x.range[0] || 1);
        return x.domain[Math.min(x.domain.length - 1, Math.max(0, Math.floor(share * x.domain.length)))];
      }
      const [d0, d1] = x.domain as [number, number];
      const v = d0 + ((px - x.range[0]) / (x.range[1] - x.range[0] || 1)) * (d1 - d0);
      return x.type === 'time' ? new Date(v).toISOString() : v;
    };
    const seen = new Set<string>();
    const data = s.marks
      .filter((m) => m.role === 'data' && m.selectable && m.centre.x >= b[0] && m.centre.x <= b[1] && m.datum)
      .filter((m) => (seen.has(markId(m)) ? false : (seen.add(markId(m)), true)))
      .map((m) => m.datum as NonNullable<SceneMark['datum']>);
    props.onBrush?.({ from: invert(b[0]), to: invert(b[1]), data });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const list = selectable();
    const s = scene();
    if (interactive() && s.timeDomain && (e.key === '+' || e.key === '=' || e.key === '-')) {
      const [from, to] = s.timeDomain;
      const f = e.key === '-' ? 1.5 : 1 / 1.5;
      const mid = (from + to) / 2;
      setView(mid - ((to - from) * f) / 2, mid + ((to - from) * f) / 2);
      e.preventDefault();
      return;
    }
    if (interactive() && s.timeDomain && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const [from, to] = s.timeDomain;
      const by = ((to - from) / 5) * (e.key === 'ArrowLeft' ? -1 : 1);
      setView(from + by, to + by);
      e.preventDefault();
      return;
    }
    if (!list.length) return;
    const at = list.indexOf(focused());
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      setFocused(list[(at + 1) % list.length]);
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      setFocused(list[(at - 1 + list.length) % list.length]);
      e.preventDefault();
    } else if ((e.key === 'Enter' || e.key === ' ') && focused() >= 0 && props.selection !== 'none') {
      select(focused());
      e.preventDefault();
    } else if (e.key === 'Escape') {
      setFocused(-1);
      select(-1);
      setBrush(null);
    }
  };

  const kids = resolveChildren(() => props.children);
  const kidList = createMemo(() => kids.toArray());
  const focusedTitle = () => scene().marks[focused()]?.title ?? '';

  return (
    <div
      ref={host}
      class="we-vis"
      tabindex={0}
      role="figure"
      aria-label={text().summary}
      aria-describedby={`${id}-table`}
      style={{
        position: 'relative',
        width: props.spec?.width ? `${props.spec.width}px` : '100%',
        // A polar chart with no size is a square as wide as its box: a ring has no use for spare
        // height, and a small one (a dial in a corner) must not be pushed off-centre by a minimum.
        height: props.spec?.height ? `${props.spec.height}px` : square() ? 'auto' : '100%',
        'aspect-ratio': square() ? '1' : undefined,
        'min-height': props.spec?.height || square() ? undefined : '120px',
        'font-family': 'var(--we-font-family)',
        color: 'var(--we-role-text)',
        'touch-action': interactive() ? 'none' : undefined,
        cursor: interactive() && scene().timeDomain ? 'grab' : undefined,
        outline: 'none',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onKeyDown={onKeyDown}
    >
      <Show
        when={!useCanvas()}
        fallback={
          <canvas
            ref={canvas}
            style={{ position: 'absolute', inset: '0', width: `${scene().width}px`, height: `${scene().height}px` }}
          />
        }
      >
        <svg
          width={scene().width}
          height={scene().height}
          viewBox={`0 0 ${scene().width} ${scene().height}`}
          aria-hidden="true"
          style={{ position: 'absolute', inset: '0', overflow: 'visible' }}
        >
          <defs>
            <clipPath id={`${id}-plot`}>
              <rect x={scene().plot.x} y={scene().plot.y} width={scene().plot.width} height={scene().plot.height} />
            </clipPath>
          </defs>
          <Index each={scene().marks}>
            {(mark, i) => (
              <SvgMark
                mark={mark()}
                index={i}
                clip={!scene().polar && mark().role === 'data' && !mark().unclipped ? `url(#${id}-plot)` : undefined}
                emphasis={emphasis(mark(), i)}
              />
            )}
          </Index>
          <Show when={brush()}>
            {(b) => (
              <rect
                x={b()[0]}
                y={scene().plot.y}
                width={b()[1] - b()[0]}
                height={scene().plot.height}
                fill={resolveColour('accent')}
                fill-opacity={0.12}
                stroke={resolveColour('accent')}
                stroke-width={1}
              />
            )}
          </Show>
        </svg>
      </Show>
      <Index each={scene().slots}>
        {(slot) => (
          <div
            class="we-vis-slot"
            style={{
              position: 'absolute',
              left: `${slot().x}px`,
              top: `${slot().y}px`,
              width: slot().width === undefined ? undefined : `${slot().width}px`,
              height: slot().height === undefined ? undefined : `${slot().height}px`,
              transform: slot().centred ? 'translate(-50%, -50%)' : undefined,
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'center',
              'pointer-events': 'auto',
            }}
          >
            {kidList()[slot().child]}
          </div>
        )}
      </Index>
      <div aria-live="polite" style={VISUALLY_HIDDEN}>
        {focusedTitle()}
      </div>
      <div id={`${id}-table`} style={props.showTable ? { 'margin-top': `${scene().height + 8}px` } : VISUALLY_HIDDEN}>
        <p>
          <For each={text().runs}>{(run) => (run.strong ? <strong>{run.text}</strong> : run.text)}</For>
        </p>
        <For each={text().tables}>
          {(table) => (
            <table>
              <caption>{table.caption}</caption>
              <thead>
                <tr>
                  <For each={table.columns}>{(c) => <th scope="col">{c}</th>}</For>
                </tr>
              </thead>
              <tbody>
                <For each={table.rows}>
                  {(row) => (
                    <tr>
                      <For each={row}>{(cell) => <td>{cell}</td>}</For>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          )}
        </For>
      </div>
    </div>
  );
}

const SVG_ANCHOR = { start: 'start', middle: 'middle', end: 'end' } as const;
const SVG_BASELINE = { hanging: 'hanging', middle: 'central', alphabetic: 'alphabetic' } as const;

/** One scene mark as an SVG element, carrying its index so events find it. */
function SvgMark(props: {
  mark: SceneMark;
  index: number;
  clip?: string;
  emphasis: { opacity: number; ring: string | null };
}) {
  const m = () => props.mark;
  const common = () => ({
    'data-mark': m().role === 'data' && m().selectable ? props.index : undefined,
    'clip-path': props.clip,
    opacity: props.emphasis.opacity === 1 ? undefined : props.emphasis.opacity,
    fill: m().kind === 'line' ? undefined : (m().fill ?? 'none'),
    stroke: props.emphasis.ring ?? m().stroke,
    'stroke-width': props.emphasis.ring ? 2 : m().strokeWidth,
    'stroke-dasharray': m().strokeDash?.join(' '),
    style: m().selectable && m().role === 'data' ? { cursor: 'pointer' } : undefined,
  });
  const title = () => (m().title ? <title>{m().title}</title> : null);
  return (
    <Switch>
      <Match when={m().kind === 'rect'}>
        <rect
          {...common()}
          x={m().x}
          y={m().y}
          width={Math.max(0, m().width ?? 0)}
          height={Math.max(0, m().height ?? 0)}
          rx={m().rx}
        >
          {title()}
        </rect>
      </Match>
      <Match when={m().kind === 'circle'}>
        <circle {...common()} cx={m().cx} cy={m().cy} r={m().r}>
          {title()}
        </circle>
      </Match>
      <Match when={m().kind === 'line'}>
        <line {...common()} x1={m().x1} y1={m().y1} x2={m().x2} y2={m().y2}>
          {title()}
        </line>
      </Match>
      <Match when={m().kind === 'path'}>
        <path {...common()} d={m().d}>
          {title()}
        </path>
      </Match>
      <Match when={m().kind === 'text'}>
        <text
          {...common()}
          stroke={m().halo}
          stroke-width={m().halo ? String(m().haloWidth ?? 4) : undefined}
          stroke-linejoin={m().halo ? 'round' : undefined}
          paint-order={m().halo ? 'stroke' : undefined}
          x={m().x}
          y={m().y}
          font-size={String(m().fontSize ?? 11)}
          font-weight={m().fontWeight === undefined ? undefined : String(m().fontWeight)}
          text-anchor={SVG_ANCHOR[m().anchor ?? 'middle']}
          dominant-baseline={SVG_BASELINE[m().baseline ?? 'middle']}
          style={{ 'pointer-events': m().selectable && m().role === 'data' ? 'auto' : 'none', 'user-select': 'none' }}
        >
          {m().text}
          {title()}
        </text>
      </Match>
    </Switch>
  );
}
