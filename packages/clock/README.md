# @we/clock

A moment being looked at, and the controls that move it. A globe, a chart and a scrubber that follow the
same clock show the same moment, with nothing passed between them.

[Time and calendars](../../docs/architecture/time-and-calendars.md) explains the moment, the playing range
and the range in view, and how templates use them. This page is for code that holds a clock.

The app keeps one registry, made in `packages/app-shell/src/shared/clocks.ts`. Templates reach it through
the clock store, modules through the `clocks` kernel, and a globe or a chart is handed it.

## What it exports

| Export                                       | What it is                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| `Clock`                                      | One clock: `play`, `pause`, `seek`, `setView`, `contribute`, `drive`, `subscribe` |
| `ClockRegistry`                              | Clocks by name. `get` makes one the first time; `peek` does not                   |
| `throttle`                                   | Listen at a slower rate, and still hear every play, pause and seek at once        |
| `clockTicks`, `momentLabel`                  | Marks along a range, and a moment written to suit it                              |
| `toTime`, `parseDuration`, `toIso`, `utcDay` | Reading and writing the dates and spans found in data                             |

```ts
import { ClockRegistry, throttle } from '@we/clock';

const clocks = new ClockRegistry();
const clock = clocks.get('events');
clock.contribute('my-list', [Date.UTC(2026, 4, 1), Date.UTC(2026, 4, 31)]);
const stop = throttle(clock, 250, (state) => showMoment(state.at));
clock.play();
```

## What to know

- **`at` is `null` until somebody sets it.** That means no particular moment: show everything.
- **`play` does nothing without something to cross**: a range, or a `rate` of its own.
- **Follow the raw clock only to draw.** It speaks every frame. Anything heavier uses `throttle`.
- **Withdraw what you contributed** with `contribute(key, null)` when you stop following.
- **Names are shared by the whole app**, so a name says what is being played, not where.

## Changing it

No dependencies and no framework: `pnpm check:neutral-stores` refuses Solid here. Frames and real time come
from a `ClockScheduler`, so tests step a clock by hand. Calendars belong in `@we/calendar`; neither package
depends on the other.

```bash
pnpm --filter @we/clock test
```
