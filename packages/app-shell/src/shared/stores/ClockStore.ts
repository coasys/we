/**
 * ClockStore — the app's clocks, as a template reads and drives them.
 *
 * A clock is a moment being shown and the playback that moves it (`@we/clock`). Things that show a
 * moment follow one by name — a globe given `clock: "events"` — and a template puts the controls
 * beside them: a play button, a scrubber, the date. All of them are the one registry in
 * `shared/clocks.ts`, which is also what a module reaches through the `clocks` kernel, so a name is
 * the same clock everywhere.
 *
 * ## Published a few times a second, not every frame
 *
 * A playing clock moves every frame, and what follows it directly (a globe's layers) moves with it.
 * A template does not: an expression re-evaluating sixty times a second would re-render whatever reads
 * it, for a label nobody can read that fast. So each clock is published here at most five times a
 * second while it plays, and at once on everything else — play, pause, a seek, a new range — so a
 * button never lags a press.
 *
 * ## The range in view
 *
 * Apart from the range a clock plays over, it may hold a range in view (`viewFrom`/`viewTo`): what a
 * timeline is scrolled to, which layers that follow the view draw. A template sets it with `setView`,
 * or zooms and pans what is there (`zoomView`, `panView`); whatever else follows the clock moves with
 * it. A press on one of those actions is published at once; a view moved frame by frame from the clock
 * itself (a timeline being dragged) is published at the pace of a playing clock.
 *
 * ## Presentation lives here
 *
 * `atIso`, `fromIso`, `toIso`, `atLabel` and `ticks` exist because a schema has no dates: a
 * `we-timestamp` takes an ISO string, and nothing in a schema could choose between hours and years. `progress` is the moment as a fraction of the range, which is what a slider moves along.
 */
import {
  type Clock,
  type ClockRegistry,
  type ClockSettings,
  type ClockState,
  type ClockTick,
  clockTicks,
  momentLabel,
  parseDuration,
  throttle,
  toIso,
  toTime,
} from '@we/clock';
import type { Accessor, ReactivityPort } from '@we/reactivity';

/** One clock, ready to render. */
export interface ClockView {
  /** The moment shown, in milliseconds since 1970, or `null` when none is set: everything shows. */
  at: number | null;
  /** The same moment for a `we-timestamp`; empty when none is set. */
  atIso: string;
  /**
   * The moment written as precisely as the range calls for — with the time of day across a day or
   * two, the month alone across decades. Empty when none is set.
   */
  atLabel: string;
  /**
   * Marks along the range, `{ at, fraction, label }`, on round moments at the scale it calls for:
   * hours, days, months or years. Place each at `fraction` of a scrubber's width.
   */
  ticks: ClockTick[];
  from: number | null;
  fromIso: string;
  to: number | null;
  toIso: string;
  /** How far through its range, 0 to 1. 1 when no moment is set, which shows everything. */
  progress: number;
  playing: boolean;
  speed: number;
  loop: boolean;
  /** Whether play would do anything: it has a range to cross or a pace of its own. */
  canPlay: boolean;
  /** The start of the range in view, or `null` when nothing has narrowed it: followers show everything. */
  viewFrom: number | null;
  viewFromIso: string;
  /** The end of the range in view; set exactly when `viewFrom` is. */
  viewTo: number | null;
  viewToIso: string;
  /** Marks along the range in view, as `ticks` are along the playing range. Empty with no view. */
  viewTicks: ClockTick[];
}

export interface ClockStore {
  /** Every clock that exists, by name. A name nothing has used yet reads as undefined. */
  clocks: Accessor<Record<string, ClockView>>;
  play: (id: string) => void;
  pause: (id: string) => void;
  toggle: (id: string) => void;
  /** Show a moment: milliseconds, or an ISO date. `null` (or empty) goes back to showing everything. */
  seek: (id: string, at: number | string | null) => void;
  /** Show the moment this far through the range, 0 its start and 1 its end. */
  seekProgress: (id: string, progress: number) => void;
  setSpeed: (id: string, speed: number) => void;
  setLoop: (id: string, loop: boolean) => void;
  /** Change several settings at once: from, to, speed, duration ("30s"), rate, loop, viewFrom, viewTo. */
  configure: (id: string, settings: ClockSettings) => void;
  /** Show this range: milliseconds or ISO dates, in either order. `null` for either clears it. */
  setView: (id: string, from: number | string | null, to: number | string | null) => void;
  /**
   * Zoom the range in view by `factor` (2 shows twice as long), keeping `around` in place — by
   * default the moment, else the middle. With no view yet it zooms the playing range.
   */
  zoomView: (id: string, factor: number, around?: number | string | null) => void;
  /** Move the range in view later by `by` — milliseconds, or a span such as `"7d"`; negative is earlier. */
  panView: (id: string, by: number | string) => void;
}

/** How often a playing clock is published to templates. */
const PUBLISH_INTERVAL = 200;

/** The marks for a range, kept until the range changes: they are worked out with the locale's dates. */
const tickCache = new WeakMap<Clock, { key: string; ticks: ClockTick[] }>();
const viewTickCache = new WeakMap<Clock, { key: string; ticks: ClockTick[] }>();

function ticksOf(
  cache: WeakMap<Clock, { key: string; ticks: ClockTick[] }>,
  clock: Clock,
  from: number | null,
  to: number | null,
): ClockTick[] {
  const key = `${from}:${to}`;
  const cached = cache.get(clock);
  if (cached?.key === key) return cached.ticks;
  const ticks = from !== null && to !== null ? clockTicks(from, to) : [];
  cache.set(clock, { key, ticks });
  return ticks;
}

/** Settings as a template wrote them, the moments among them read from ISO dates as well as milliseconds. */
function momentsIn(settings: ClockSettings): ClockSettings {
  const read = { ...settings };
  for (const key of ['from', 'to', 'viewFrom', 'viewTo'] as const) {
    if (key in read) read[key] = momentOf(read[key] as number | string | null | undefined);
  }
  return read;
}

/** A moment a template wrote: milliseconds or an ISO date; null when it is neither. */
const momentOf = (value: number | string | null | undefined): number | null =>
  value === null || value === undefined || value === '' ? null : (toTime(value) ?? null);

function view(clock: Clock, state: ClockState): ClockView {
  return {
    at: state.at,
    atIso: toIso(state.at),
    atLabel: momentLabel(state.at, state.from, state.to),
    ticks: ticksOf(tickCache, clock, state.from, state.to),
    from: state.from,
    fromIso: toIso(state.from),
    to: state.to,
    toIso: toIso(state.to),
    progress: clock.progress(),
    playing: state.playing,
    speed: state.speed,
    loop: state.loop,
    canPlay: state.rate !== null || (state.from !== null && state.to !== null && state.to > state.from),
    viewFrom: state.viewFrom,
    viewFromIso: toIso(state.viewFrom),
    viewTo: state.viewTo,
    viewToIso: toIso(state.viewTo),
    viewTicks: ticksOf(viewTickCache, clock, state.viewFrom, state.viewTo),
  };
}

/**
 * The app's clock store, built where the host composes its stores. Its subscriptions to the clocks
 * go when the owner it is built under is disposed.
 */
export function createClockStore({
  reactivity,
  clocks: clockRegistry,
}: {
  reactivity: ReactivityPort;
  /** The app's clocks by name — `createAppClocks`, made where the stores are composed. */
  clocks: ClockRegistry;
}): ClockStore {
  const { signal, untrack, onCleanup } = reactivity;
  const [clocks, setClocks] = signal<Record<string, ClockView>>({});
  // The port's setter takes a value, so one clock's view is written over what the others hold now.
  const show = (id: string, clock: Clock, state: ClockState) =>
    setClocks({ ...untrack(clocks), [id]: view(clock, state) });

  const publish = (id: string, clock: Clock) => {
    const unsubscribe = throttle(clock, PUBLISH_INTERVAL, (state) => show(id, clock, state));
    show(id, clock, clock.get());
    return unsubscribe;
  };

  const unsubscribes = clockRegistry.ids().map((id) => publish(id, clockRegistry.get(id)));
  unsubscribes.push(clockRegistry.onCreate((id, clock) => unsubscribes.push(publish(id, clock))));
  onCleanup(() => unsubscribes.forEach((unsubscribe) => unsubscribe()));

  const clock = (id: string) => clockRegistry.get(String(id));
  /** Do something to a clock and publish it now, rather than when the throttle next would. */
  const pressed = (id: string, act: (clock: Clock) => void) => {
    const target = clock(id);
    const before = target.get();
    act(target);
    const after = target.get();
    if (after !== before) show(String(id), target, after);
  };

  const store: ClockStore = {
    clocks,
    play: (id) => clock(id).play(),
    pause: (id) => clock(id).pause(),
    toggle: (id) => clock(id).toggle(),
    seek: (id, at) => {
      if (at === null || at === '') return clock(id).seek(null);
      const time = toTime(at);
      if (time !== undefined) clock(id).seek(time);
    },
    seekProgress: (id, progress) => {
      const value = Number(progress);
      if (!Number.isFinite(value)) return;
      clock(id).seekFraction(value);
    },
    setSpeed: (id, speed) => clock(id).configure({ speed: Number(speed) }),
    setLoop: (id, loop) => clock(id).configure({ loop: loop === true }),
    configure: (id, settings) => clock(id).configure(momentsIn(settings ?? {})),
    // A press on a template's control is shown at once, as every other action is: only a view moved
    // frame by frame (a drag, followed from the clock itself) waits for the next publish.
    setView: (id, from, to) => pressed(id, (c) => c.setView(momentOf(from), momentOf(to))),
    zoomView: (id, factor, around) => pressed(id, (c) => c.zoomView(Number(factor), momentOf(around))),
    panView: (id, by) =>
      pressed(id, (c) => {
        if (typeof by !== 'string') return c.panView(Number(by));
        const earlier = by.trim().startsWith('-');
        const span = parseDuration(by.trim().replace(/^-/, ''));
        if (span !== undefined) c.panView(earlier ? -span : span);
      }),
  };

  return store;
}
