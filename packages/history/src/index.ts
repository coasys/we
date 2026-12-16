/**
 * Undo, for a data layer that is shared, eventually consistent and last-write-wins.
 *
 * Ctrl+Z on a single-user document is a solved problem: keep snapshots, put one back. None of that
 * survives contact with a neighbourhood. Two people are on the same canvas, the executor merges
 * whatever arrives, and "restore the state before my last change" would silently throw away a peer's
 * move that landed in between — an undo that destroys somebody else's work is worse than no undo.
 *
 * So this is the model Yjs's `UndoManager` uses, and for the same reason: **a stack of this agent's
 * own inverse operations, applied as new forward writes**. Undo is not a rollback. It is another
 * write, through the same store action every other write goes through, competing on exactly the same
 * terms. A peer's change to a different record is untouched; a peer's change to the *same* record
 * loses to my undo the way it would lose to any other write of mine, which is a rule people already
 * understand.
 *
 * Three consequences worth stating, because each one is a decision rather than a limitation:
 *
 * - **The stack is private and unshared.** Ctrl+Z means "what *I* just did". It is never written to
 *   the space, and a peer pressing undo on their machine walks their own list.
 * - **Undo is "put that back", not "rewind time".** If a peer moved card B while I moved card A, my
 *   undo puts A back and leaves B where they put it. Anything else is a whole-canvas snapshot, which
 *   is the version that destroys their work.
 * - **It cannot cover an irreversible write.** An AD4M delete drops the links and a re-create gets a
 *   new id, so everything pointing at the old one breaks. Deletion is deliberately outside the
 *   history rather than faked inside it — see `stale` for the weaker version of the same problem.
 *
 * ## What is in an entry
 *
 * Closures, not a diff. The store that made the write is the only thing that knows how to reverse
 * it — which action, which arguments, which dataset — and a generic diff format would mean this
 * package learning what a placement is. So an entry carries `undo` and `redo` as calls back into
 * the store, and this owns only the ordering, the scope and the staleness rule.
 *
 * ## `stale` is the rule that prevents the visible misbehaviour
 *
 * An entry says "it was at (100, 200) and I moved it to (400, 300)". If a peer has moved it since,
 * undoing teleports the card out from under them and discards what they did. So before applying
 * one, the stack asks whether the world still matches what the entry last left — and drops it if
 * not, rather than fighting for it. Cheap, because the value is already on screen; and it is the
 * same "has the data moved" question the optimistic layer and the manual layout each ask.
 *
 * ## Scope
 *
 * Entries belong to a scope — a canvas id, a board id — and changing scope clears both stacks.
 * Without it, pressing undo after switching canvases moves a card on a canvas nobody is looking at,
 * which is the most confusing thing an undo can do.
 */
import type { ReactivityPort } from '@we/reactivity';

/** One reversible act, as the store that performed it describes it. */
export interface HistoryEntry {
  /**
   * What this entry belongs to — a canvas id, a board id.
   *
   * Compared by equality and nothing else. A stack whose scope changes is a stack about somewhere
   * the reader is no longer looking, and replaying it there is never what Ctrl+Z meant.
   */
  scope: string;
  /** A short phrase naming the act, for a tooltip or a toast: "move 3 cards". */
  label: string;
  /** Put it back. Called with no arguments; the store closed over everything it needs. */
  undo: () => Promise<void> | void;
  /** Do it again, after an undo. */
  redo: () => Promise<void> | void;
  /**
   * Whether replaying in this direction would overwrite something this agent has not seen.
   *
   * **It takes the direction, and it has to.** Staleness is "does the world still match what this
   * entry last left behind", and what it left behind depends on which way it was last replayed: an
   * entry that has just been undone left the *old* value, so asking whether the world still holds
   * the new one would call every redo stale and make redo do nothing at all. That is exactly the
   * bug the first version of this had, and it is invisible from the store side — a redo that
   * silently drops its entry looks like a key that does not work.
   *
   * So: `undo` asks whether the world still holds what the entry wrote; `redo` asks whether it
   * still holds what the undo put back.
   *
   * Absent means "always applicable", which is right for an act nothing else can contend. For
   * anything on shared, last-write-wins data it should be supplied. Answering true drops the entry
   * and the press does nothing, because the alternative is quietly overwriting somebody else.
   */
  stale?: (direction: 'undo' | 'redo') => boolean;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  /** The label of the entry a press would undo, for a tooltip. Empty when there is none. */
  undoLabel: string;
  redoLabel: string;
}

export const EMPTY: HistoryState = { canUndo: false, canRedo: false, undoLabel: '', redoLabel: '' };

/**
 * How many acts are remembered.
 *
 * Deep enough that nobody reaches the end by accident, shallow enough that a stack of closures over
 * record ids never becomes something worth thinking about. Each entry is a few hundred bytes.
 */
const DEFAULT_LIMIT = 50;

export interface History {
  /** Record an act that has just been performed. Clears the redo stack — see `push`. */
  push(entry: HistoryEntry): void;
  /** Undo the most recent act in scope, skipping any the world has moved past. */
  undo(): Promise<void>;
  redo(): Promise<void>;
  /** Forget everything. Called when the scope changes, and on the way out of a canvas. */
  clear(): void;
  /**
   * Point the stacks at a new scope, clearing them if it differs.
   *
   * Idempotent, so a caller may hand it the current canvas on every render without thinking about
   * it — which is how it is actually used, since nothing else knows the moment a canvas changes.
   */
  scopeTo(scope: string): void;
  state(): HistoryState;
}

/**
 * A history whose state is held in a signal from the host's reactivity port.
 *
 * Injected rather than imported, as `@we/optimism` takes it and for the same reason: this package
 * must not depend on a framework, and its consumers are all reactive.
 */
export function createHistory(signal: ReactivityPort['signal'], options: { limit?: number } = {}): History {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const [state, setState] = signal<HistoryState>(EMPTY);

  let scope = '';
  let past: HistoryEntry[] = [];
  let future: HistoryEntry[] = [];
  /*
    One at a time.

    Undo issues a write and the write is asynchronous, so a reader holding Ctrl+Z down can start a
    second before the first has landed. Both would read the same "before" value, and the second
    would then be judged stale by a world the first had already changed — so the stack would eat an
    entry per keypress while only one of them did anything.
  */
  let running = false;

  /** The entry a press would replay, which is the top of the stack. */
  const top = (stack: HistoryEntry[]) => (stack.length ? stack[stack.length - 1] : undefined);

  function publish(): void {
    setState({
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      undoLabel: top(past)?.label ?? '',
      redoLabel: top(future)?.label ?? '',
    });
  }

  /** Drop entries the world has moved past, from the top down, and hand back the first that holds. */
  function nextApplicable(stack: HistoryEntry[], direction: 'undo' | 'redo'): HistoryEntry | undefined {
    while (stack.length) {
      const entry = stack[stack.length - 1];
      if (entry.scope !== scope || entry.stale?.(direction) === true) {
        stack.pop();
        continue;
      }
      return stack.pop();
    }
    return undefined;
  }

  async function step(from: HistoryEntry[], to: HistoryEntry[], direction: 'undo' | 'redo'): Promise<void> {
    if (running) return;
    const entry = nextApplicable(from, direction);
    if (!entry) {
      publish();
      return;
    }
    running = true;
    publish();
    try {
      await (direction === 'undo' ? entry.undo() : entry.redo());
      to.push(entry);
    } catch (error) {
      /*
        A failed replay is dropped rather than put back.

        Whatever went wrong — the record is gone, the dataset closed, the write was refused — is not
        something pressing the key again will fix, and an entry that stays on top of the stack makes
        every subsequent press retry the one act that cannot work. The store that owns the action
        has already said so in its own words; this is not the layer to raise a second message from.
      */
      console.error(`history: could not ${direction} "${entry.label}"`, error);
    } finally {
      running = false;
      publish();
    }
  }

  return {
    push(entry) {
      if (entry.scope !== scope) {
        // An entry for somewhere else is the caller and this disagreeing about where the reader is.
        // Taking the entry's word for it is the safe way round: the alternative is silently
        // dropping a real act, where this at most clears a stack that was about to be cleared.
        scope = entry.scope;
        past = [];
      }
      past.push(entry);
      if (past.length > limit) past.shift();
      /*
        A new act ends the future.

        The standard rule, and it is *this agent's* act that ends it — a peer's write does not,
        because the reader has not changed their mind about anything. What a peer's write does is
        make entries stale, which is a different mechanism with a different outcome.
      */
      future = [];
      publish();
    },
    undo: () => step(past, future, 'undo'),
    redo: () => step(future, past, 'redo'),
    clear() {
      past = [];
      future = [];
      publish();
    },
    scopeTo(next) {
      if (next === scope) return;
      scope = next;
      past = [];
      future = [];
      publish();
    },
    state,
  };
}

// ── One stack per key ─────────────────────────────────────────────────────────

/**
 * What replaying an entry did. `false`, or `{ applied: false }`, says its guards found the world
 * moved and nothing was written; `ids` names records the replay made again, by the id each had, so
 * the other entries under the key can follow them.
 */
export type ReplayOutcome = void | boolean | { applied: boolean; ids?: Readonly<Record<string, string>> };

/** One reversible act under a key. */
export interface KeyedEntry {
  /** A short phrase naming the act, for a tooltip or a notice: "move 3 cards". */
  label: string;
  undo: () => Promise<ReplayOutcome> | ReplayOutcome;
  redo: () => Promise<ReplayOutcome> | ReplayOutcome;
  /** Roughly how many bytes it holds, for the budgets. Absent: counted as nothing. */
  size?: number;
  /** Follow records made again under new ids, where the entry names them. */
  rename?: (ids: Readonly<Record<string, string>>) => void;
  /**
   * Acts pushed one after another under the same key with the same `coalesce`, and nothing undone
   * between them, are one act: the later is handed to the earlier's `absorb`, and is not pushed when
   * it answers true. Six nudges of a slider are one press of undo.
   */
  coalesce?: string;
  absorb?: (later: KeyedEntry) => boolean;
}

/** What one press did. */
export type PressOutcome =
  | { done: 'applied'; label: string }
  /** The entry on top no longer applied as a whole: it was dropped, and nothing else was done. */
  | { done: 'skipped'; label: string }
  | { done: 'nothing' };

export interface HistoriesOptions {
  /** The most entries one key remembers. */
  limit?: number;
  /** The most keys remembered at once; the least recently used goes first. */
  keys?: number;
  /** The most bytes all keys hold together. */
  bytes?: number;
  /** The most bytes one key holds; its oldest entries go first. */
  bytesPerKey?: number;
}

export interface Histories {
  /** Record an act under `key` that has just been performed. Ends that key's redo. */
  push(key: string, entry: KeyedEntry): void;
  /**
   * Undo the latest act under `key`. When it no longer applies as a whole it is dropped and the press
   * does nothing else: one press, one visible result, which the caller says aloud.
   */
  undo(key: string): Promise<PressOutcome>;
  redo(key: string): Promise<PressOutcome>;
  state(key: string): HistoryState;
  /** Every key holding anything, and its state. */
  all(): Readonly<Record<string, HistoryState>>;
  /** Of these keys, the one whose next act in `direction` is the latest: one order across several stacks. */
  latest(keys: readonly string[], direction: 'undo' | 'redo'): string | undefined;
  /** Tell every entry under `key` that records it names now have these ids. */
  rename(key: string, ids: Readonly<Record<string, string>>): void;
  /** Forget everything under `key`. */
  clear(key: string): void;
  /** Forget every key, as on signing out. */
  clearAll(): void;
}

interface Stack {
  past: (KeyedEntry & { seq: number })[];
  future: (KeyedEntry & { seq: number })[];
  used: number;
  running: boolean;
}

const sizeOf = (stack: Stack) => [...stack.past, ...stack.future].reduce((sum, entry) => sum + (entry.size ?? 0), 0);

/** Whether a replay wrote anything, and the ids it answered with. */
function outcomeOf(result: ReplayOutcome): { applied: boolean; ids?: Readonly<Record<string, string>> } {
  if (result === false) return { applied: false };
  if (result && typeof result === 'object') return result;
  return { applied: true };
}

/**
 * A stack per key — a canvas, a template being edited, a theme — kept for the session, so leaving a
 * canvas and coming back finds its undo where it was, and the editor's stack and a canvas's live side
 * by side. The state of every key is one signal from the host's reactivity port.
 *
 * Entries are replayed all or nothing by whoever made them; this owns the order, the budgets and what
 * a press does when the top entry no longer applies: it is dropped, and the press stops there.
 */
export function createHistories(signal: ReactivityPort['signal'], options: HistoriesOptions = {}): Histories {
  const limit = options.limit ?? DEFAULT_LIMIT;
  const maxKeys = options.keys ?? 32;
  const maxBytes = options.bytes ?? 4_000_000;
  const maxBytesPerKey = options.bytesPerKey ?? 512_000;
  const [states, setStates] = signal<Readonly<Record<string, HistoryState>>>({});
  const stacks = new Map<string, Stack>();
  let seq = 0;
  let clock = 0;

  const top = <T>(list: T[]) => list[list.length - 1];
  const stateOf = (stack: Stack): HistoryState => ({
    canUndo: stack.past.length > 0,
    canRedo: stack.future.length > 0,
    undoLabel: top(stack.past)?.label ?? '',
    redoLabel: top(stack.future)?.label ?? '',
  });

  function publish(): void {
    const next: Record<string, HistoryState> = {};
    for (const [key, stack] of stacks) if (stack.past.length || stack.future.length) next[key] = stateOf(stack);
    setStates(next);
  }

  function stackOf(key: string): Stack {
    let stack = stacks.get(key);
    if (!stack) stacks.set(key, (stack = { past: [], future: [], used: 0, running: false }));
    stack.used = ++clock;
    return stack;
  }

  /** Hold the budgets: a key's oldest entries past its bytes, then the least recently used keys. */
  function trim(): void {
    for (const stack of stacks.values()) {
      while (stack.past.length > limit) stack.past.shift();
      while (stack.past.length > 1 && sizeOf(stack) > maxBytesPerKey) stack.past.shift();
    }
    const total = () => [...stacks.values()].reduce((sum, stack) => sum + sizeOf(stack), 0);
    while (stacks.size > maxKeys || (stacks.size > 1 && total() > maxBytes)) {
      const oldest = [...stacks.entries()].sort(([, a], [, b]) => a.used - b.used)[0];
      if (!oldest) break;
      stacks.delete(oldest[0]);
    }
  }

  async function press(key: string, direction: 'undo' | 'redo'): Promise<PressOutcome> {
    const stack = stacks.get(key);
    if (!stack || stack.running) return { done: 'nothing' };
    stack.used = ++clock;
    const [from, to] = direction === 'undo' ? [stack.past, stack.future] : [stack.future, stack.past];
    const entry = from.pop();
    if (!entry) return { done: 'nothing' };
    stack.running = true;
    publish();
    try {
      const outcome = outcomeOf(await (direction === 'undo' ? entry.undo() : entry.redo()));
      if (!outcome.applied) return { done: 'skipped', label: entry.label };
      // Moved now, so `latest` orders it by when it was last replayed.
      to.push({ ...entry, seq: ++seq });
      if (outcome.ids && Object.keys(outcome.ids).length)
        for (const other of [...stack.past, ...stack.future]) other.rename?.(outcome.ids);
      return { done: 'applied', label: entry.label };
    } catch (error) {
      // What failed is not something pressing again fixes; the entry goes rather than blocking the stack.
      console.error(`history: could not ${direction} "${entry.label}"`, error);
      return { done: 'skipped', label: entry.label };
    } finally {
      stack.running = false;
      publish();
    }
  }

  return {
    push(key, entry) {
      const stack = stackOf(key);
      const last = top(stack.past);
      const absorbed =
        entry.coalesce !== undefined &&
        !stack.future.length &&
        last?.coalesce === entry.coalesce &&
        last.absorb?.(entry) === true;
      if (absorbed) {
        last.seq = ++seq;
        publish();
        return;
      }
      stack.past.push({ ...entry, seq: ++seq });
      // A new act of this agent's ends the future; a peer's write only makes entries not apply.
      stack.future = [];
      trim();
      publish();
    },
    undo: (key) => press(key, 'undo'),
    redo: (key) => press(key, 'redo'),
    state: (key) => states()[key] ?? EMPTY,
    all: () => states(),
    latest(keys, direction) {
      let best: { key: string; seq: number } | undefined;
      for (const key of keys) {
        const stack = stacks.get(key);
        const next = stack && top(direction === 'undo' ? stack.past : stack.future);
        if (next && (!best || next.seq > best.seq)) best = { key, seq: next.seq };
      }
      return best?.key;
    },
    rename(key, ids) {
      const stack = stacks.get(key);
      if (stack) for (const entry of [...stack.past, ...stack.future]) entry.rename?.(ids);
    },
    clear(key) {
      if (!stacks.delete(key)) return;
      publish();
    },
    clearAll() {
      stacks.clear();
      publish();
    },
  };
}
