# @we/history

Undo and redo for data that other people are changing too. It keeps a list of what **this person** just
did, each with a way to put it back. Undo is a new write, not a return to an earlier state, so a change
somebody else made to another record stays.

The list is kept in memory. It is never saved or shared.

## What it exports

**`createHistories(signal, options)`** keeps one stack per key, such as a canvas or a template being
edited. Leaving a canvas and coming back finds its undo where it was. The app's `HistoryStore` and the
template editor use this one.

**`createHistory(signal, options)`** keeps a single stack for one scope, and clears it when the scope
changes. The app's canvas records use it.

Both take `signal` from a [`ReactivityPort`](../reactivity-system/shared/README.md), so a button can follow
`canUndo` and `undoLabel`.

```ts
import { createHistories } from '@we/history';

const histories = createHistories(reactivity.signal);
histories.push('canvas:1', {
  label: 'move a card',
  undo: () => moveTo(before),
  redo: () => moveTo(after),
});
const outcome = await histories.undo('canvas:1'); // { done: 'applied', label: 'move a card' }
```

## What to know

- **Push after the act has happened.** A new act ends that key's redo.
- **Never overwrite what you have not seen.** With `createHistories`, return `false` from `undo` or `redo`
  when the data has moved on; the entry is dropped and the press answers `skipped`. With `createHistory`,
  give the entry a `stale(direction)`.
- **Say `skipped` aloud.** One press does one thing; it does not go on to an older entry.
- **A deleted record may return under a new id.** Answer with `ids`, and entries that have a `rename` follow.
- **Use `coalesce` and `absorb`** to make many small acts one press, such as a slider being dragged.
- **Entries are functions, not data.** Whoever made the write knows how to reverse it. This package knows
  only the order, the limits and what a press does.

## Changing it

It depends on `@we/reactivity` and no framework; `pnpm check:neutral-stores` checks that.

```bash
pnpm --filter @we/history test
```
