/**
 * The sums behind the tide, as expressions.
 *
 * The hours run from midnight at the start of the first day on the programme. Between one turn and the
 * next the water rises or falls along a smooth step, which is what a tide does to within a hand's
 * breadth: slow at the turn, fastest halfway. The causeway is dry for two hours either side of low
 * water, and the level that stands for is the one place the two ways of saying it meet.
 *
 * A space with a single water written down still has a tide: the rest are set six and a quarter hours
 * apart from it, until somebody writes the next one in.
 */

/** `13:30` as hours. */
export const hours = (time: string) => `(split(${time}, ':')[0] * 1 + split(${time}, ':')[1] / 60)`;

/** Hours since the first day as a clock says them: `32.5` is `08:30`. */
export const clock = (hour: string) =>
  `[round((${hour}) * 60) + 14400].map(m, join([(m % 1440 - m % 60) / 60, m % 60].map(n, (n < 10 ? '0' : '') + n), ':'))[0]`;

/** Every day something is on, first to last; before a programme is written, the days of the tide table. */
export const DAYS = `sortBy(distinct((count(local.items) ? local.items : local.tides).map(i, i.date)).map(d, { date: d }), 'date').map(d, d.date)`;

const FROM_FIRST = `(time(t.date) - time(first(${DAYS}))) / 3600000 + ${hours('t.time')}`;
const WRITTEN = `local.tides.map(t, { at: ${FROM_FIRST}, up: t.height == 'high' ? 1 : 0 })`;
const STEPS = `[${Array.from({ length: 40 }, (_, i) => i - 20).join(', ')}]`;

/** The turns of the tide in order: `{ at, up }`, `up` 1 at high water and 0 at low. */
export const TURNS = `sortBy(count(local.tides) == 1 ? flat(${WRITTEN}.map(w, ${STEPS}.map(n, { at: w.at + n * 6.21, up: n % 2 == 0 ? w.up : 1 - w.up }))) : ${WRITTEN}, 'at')`;

/** What the parts read, worked out once: `sea.days` and `sea.turns`. */
export const SEA = `[{ days: ${DAYS}, turns: ${TURNS} }]`;

export const SAFE_HOURS = 2;
/** The water's height when the causeway goes under, between 0 and 1. */
const COVERED = 0.246;

/** How high the water stands at an hour, 0 to 1; half way up where the table does not say. */
export const level = (hour: string) =>
  `[{ a: last(sea.turns.filter(t, t.at <= ${hour})), b: sea.turns.find(t, t.at > ${hour}) }].map(p, p.a && p.b ? { u: p.a.up, v: p.b.up, x: (${hour} - p.a.at) / (p.b.at - p.a.at) } : { u: 0.5, v: 0.5, x: 0 }).map(q, q.u + (q.v - q.u) * q.x * q.x * (3 - 2 * q.x))[0]`;
export const dry = (height: string) => `${height} < ${COVERED}`;

/** When the causeway is dry, as `{ from, to }` in hours. */
export const CROSSINGS = `sea.turns.filter(t, t.up == 0).map(t, { from: t.at - ${SAFE_HOURS}, to: t.at + ${SAFE_HOURS} })`;
