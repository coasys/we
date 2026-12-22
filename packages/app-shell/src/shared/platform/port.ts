/**
 * What a store reaches of the place it runs: storage, the address, the window's size and media
 * queries, its input events, animation frames, the drawn document, the other windows of the app,
 * the clipboard — and its time, its timers and its ids.
 *
 * The stores are written against `@we/reactivity` so another framework can host them; this is the
 * same seam for the environment. Every member is what some store under `shared/stores/` actually
 * uses, and nothing more: a store reads `platform.storage`, never `localStorage`, so one runs in a
 * browser, under a test with no DOM, or on a host that draws nothing, given an implementation of
 * this. `pnpm check:neutral-stores` refuses a browser global, a timer, a clock or a random id read
 * directly in a store, a kernel or any module under `shared/` they load.
 *
 * Time is here although every JavaScript runtime has it. A store's clock and ids are the host's to
 * give, like its storage: two compositions in one process, or a test, each control their own, where
 * a runner's fake clock can only replace the one the whole process shares.
 *
 * It is the environment half of {@link PlatformAdapter}, which extends it: the adapter an app
 * supplies says where the app is running, and a browser renderer (web, Electron, Tauri) answers
 * these with {@link createBrowserPlatform}.
 */
import type { ImageCodec } from '@we/entities';
import type { ThemeOverrides } from '@we/schema-shared';

/** A string store by key, as `localStorage` is. Reads of a key never written answer null. */
export interface PlatformStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /**
   * `setItem` that answers whether the write was kept durably: `false` where the store could hold
   * it only in page memory (a browser storage refused or absent). A store that cannot say leaves
   * it undeclared — a caller must not then claim a durable save either way.
   */
  setItemDurable?(key: string, value: string): boolean;
}

/** Where the app is, as the address bar says it. `search` and `hash` keep their `?` and `#`. */
export interface PlatformAddress {
  pathname: string;
  search: string;
  hash: string;
  /** `https://we.example`; the text `null` where the app is not served over a network (a file). */
  origin: string;
  /** `https:`, `file:`, a host's own scheme. */
  protocol: string;
}

/** A media query, followed. */
export interface PlatformMediaQuery {
  matches(): boolean;
  /** Called with whether it matches each time that changes. Returns its own removal. */
  onChange(listener: (matches: boolean) => void): () => void;
}

/** The window's input events the stores listen for, and what each carries. */
export interface PlatformEvents {
  resize: Event;
  /** The window came to the front again. */
  focus: FocusEvent;
  popstate: PopStateEvent;
  /** The device came back onto a network. */
  online: Event;
  keydown: KeyboardEvent;
  pointermove: PointerEvent;
  pointerup: PointerEvent;
  pointercancel: PointerEvent;
  /** The window about to close or reload: cancelling it asks the person first, where the platform does. */
  beforeunload: BeforeUnloadEvent;
}

/** A computed style, as far as a store reads one: a property's value by name, '' when it has none. */
export interface ComputedStyle {
  getPropertyValue(name: string): string;
}

/** A box on screen, in viewport pixels. */
export interface PlatformRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The document the app is drawn into: what the stores publish on its root, find in it and measure.
 *
 * Where nothing is drawn every lookup answers null and every write is kept by the implementation
 * (the test one records them), so a store needs no "is there a document" branch of its own.
 */
/** One element a `morph` carries from its old box to its new one. */
export interface MorphSubject {
  /** Finds it, before the change and after: a new element where it lands is the same subject. */
  selector: string;
  /** The side its contents are held at while its box grows or shrinks. */
  anchor: 'left' | 'right';
}

export interface PlatformDocument {
  /**
   * Set a custom property on the document's root, or remove it with null — the chrome insets and
   * transitions chrome outside the stores' arithmetic reads (`--we-chrome-left`).
   */
  setRootProperty(name: string, value: string | null): void;
  /** Set an attribute on the document's root, or remove it with null (`data-we-theme`). */
  setRootAttribute(name: string, value: string | null): void;
  /**
   * Write a theme's variables on the document's root, as a set: the previous theme's are cleared,
   * and a `crossFade` fades from it. Where nothing is drawn the implementation keeps what it was asked.
   */
  applyTheme(theme: ThemeOverrides, options?: { crossFade?: boolean }): void;
  /** The text of a `<style>` element by id in the document's head, made when it is missing. */
  setStyleSheet(id: string, css: string): void;
  /**
   * Make `update`'s change to the page as one move: the page as it was gives way to the page as it is
   * after, and each subject (the elements `selector` finds, before and after) travels from its old
   * box to its new one, its contents drawn at their own size and clipped by the box rather than
   * stretched to fit it, held at its `anchor` side.
   *
   * What a panel taking the whole window, and giving it back, is drawn with: the template beside it
   * no longer re-lays itself out at every width on the way. Where the document cannot (no View
   * Transitions, or a reader who asked for less motion) the change happens at once. `update` runs
   * either way, exactly once.
   */
  morph(update: () => void, subjects: readonly MorphSubject[]): void;
  /**
   * Read the computed style of the root, or of a hidden element wearing `properties` when given:
   * what a theme's settings come back as. `read` runs while the element is in the document.
   */
  readComputedStyle<T>(read: (style: ComputedStyle) => T, properties?: Record<string, string>): T | null;
  /**
   * Bring the element with this id into view, `block` saying where in the view it lands. Answers
   * whether there was one to bring, so a store waiting on something still being drawn can look again.
   */
  reveal(id: string, options?: { block?: 'start' | 'center' | 'end' | 'nearest' }): boolean;
  /**
   * Put focus inside an element the host registered with a store: on what it marks `aria-selected`,
   * else on the first thing in it that takes focus. Answers whether anything took it — false while it
   * is held `inert` or has nothing drawn yet, so a store waiting on it can look again.
   */
  focusInto(element: unknown): boolean;
  /**
   * Post a message to every embedded frame showing a page from one of `origins`, with that origin as
   * the target, so nothing else embedded hears it. Answers how many frames it reached.
   */
  postToFrames(message: unknown, origins: readonly string[]): number;
  /** The box the first element matching a CSS selector is drawn in, or null when none is. */
  measure(selector: string): PlatformRect | null;
  /** A value written so a selector matches it exactly, as `CSS.escape`. */
  escape(value: string): string;
  /**
   * Asks the person for one file and hands back what it holds, `accept` being the input's `accept`
   * list. A browser opens its file dialog only from a click it is still handling, so call this straight
   * from the click that asked. Resolves `null` when the dialog is closed without a choice.
   */
  pickFileBytes(accept: string): Promise<Uint8Array | null>;
  /** The window's title. */
  title(): string;
  setTitle(title: string): void;
  /** The address of the window's icon, or null when the page declares none. */
  iconHref(): string | null;
  setIconHref(href: string): void;
}

/** Timers, as the runtime's: an id from each start, which its clear takes. */
export interface PlatformTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

/**
 * A channel to this app's other windows on this device, as `BroadcastChannel` is, narrowed to what
 * is used. It never delivers a window its own messages.
 */
export interface PlatformChannel {
  post(message: unknown): void;
  /** Returns its own removal. */
  subscribe(listener: (message: unknown) => void): () => void;
  close(): void;
}

/** Whether this window is the one being looked at, followed. */
export interface PlatformFocus {
  hasFocus(): boolean;
  /** Called when the window is brought to the front or shown again. Returns its own removal. */
  onFocusGained(listener: () => void): () => void;
  /** Called when the window is going away (closed, navigated from). Returns its own removal. */
  onHide(listener: () => void): () => void;
}

export interface PlatformPort {
  /** Kept on this device across sessions. */
  storage: PlatformStorage;
  /** Kept for this window's session only (a tab, until it closes). */
  sessionStorage: PlatformStorage;
  /** The address the app is at now. */
  location(): PlatformAddress;
  /** The window's history, by path-and-query URL. */
  history: {
    push(url: string): void;
    replace(url: string): void;
    back(): void;
  };
  /** Load the app again from the start. */
  reload(): void;
  /** The window's size, in CSS pixels. */
  viewport(): { width: number; height: number };
  /** A media query (`(prefers-color-scheme: dark)`), followed while the app runs. */
  matchMedia(query: string): PlatformMediaQuery;
  /**
   * Listen for one of the window's events; `capture` hears it before anything in the page does.
   * Returns its own removal.
   */
  listen<K extends keyof PlatformEvents>(
    type: K,
    listener: (event: PlatformEvents[K]) => void,
    options?: { capture?: boolean },
  ): () => void;
  /** Call `callback` before the next frame is painted. Returns a cancel. */
  frame(callback: () => void): () => void;
  /**
   * How a picture is scaled down and encoded before it is stored — an avatar, a cover, an image in a
   * post. Drawing one needs a renderer, which is the host's: a browser's canvas, or none at all.
   */
  images: ImageCodec;
  document: PlatformDocument;
  /** A channel by name to the app's other windows on this device, or null where there are none to reach. */
  channel(name: string): PlatformChannel | null;
  focus: PlatformFocus;
  /** Put text on the clipboard. Answers whether it got there. Called inside the gesture that asked. */
  copyText(text: string): Promise<boolean>;
  timers: PlatformTimers;
  /** Wall-clock milliseconds since the epoch, as Date.now(). */
  now(): number;
  /**
   * Milliseconds on a clock that only moves forward, from an origin of the host's choosing, as
   * performance.now(): for how long something took, and for playback, where a wall clock set back
   * would run time backwards.
   */
  elapsed(): number;
  /** A fresh random id (a UUID), as crypto.randomUUID(). */
  randomId(): string;
}
