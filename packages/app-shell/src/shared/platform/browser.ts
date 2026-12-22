/**
 * The platform port in a browser — the one every app that renders into a web page supplies (the web
 * host, and the Electron and Tauri windows, which are browsers too).
 *
 * The one place outside `frameworks/` the stores' environment touches the window's globals.
 */
import { canvasImageCodec } from '@we/entities';
import { applyThemeVars } from '@we/schema-shared';

import { focusableWithin } from '../focusable';
import { originOf } from '../originOf';
import { pickFile } from '../pickFile';
import type {
  MorphSubject,
  PlatformChannel,
  PlatformDocument,
  PlatformEvents,
  PlatformFocus,
  PlatformPort,
  PlatformStorage,
} from './port';

/**
 * A browser storage, or a map standing in for it where the browser refuses one (storage blocked by
 * the person's settings, a sandboxed frame): a write that cannot be kept is lost with the page,
 * rather than throwing into whatever wrote it.
 */
function browserStorage(pick: () => Storage): PlatformStorage {
  const fallback = new Map<string, string>();
  const storage = (): Storage | null => {
    try {
      return pick();
    } catch {
      return null;
    }
  };
  return {
    getItem: (key) => {
      try {
        return storage()?.getItem(key) ?? fallback.get(key) ?? null;
      } catch {
        return fallback.get(key) ?? null;
      }
    },
    setItem: (key, value) => {
      try {
        const s = storage();
        if (s) return s.setItem(key, value);
      } catch {
        // Full or refused: kept for this page instead.
      }
      fallback.set(key, value);
    },
    setItemDurable: (key, value) => {
      try {
        const s = storage();
        if (s) {
          s.setItem(key, value);
          return true;
        }
      } catch {
        // Full or refused: kept for this page instead.
      }
      fallback.set(key, value);
      return false;
    },
    removeItem: (key) => {
      fallback.delete(key);
      try {
        storage()?.removeItem(key);
      } catch {
        // Nothing kept there to remove.
      }
    },
  };
}

type PostToFrame = (message: unknown, targetOrigin: string) => void;

/** Set on the root while a `morph` plays: CSS transitions stand down, so the page after is its final self. */
const MORPHING_ATTR = 'data-we-morphing';
const MORPH_SHEET = 'we-morph';

/**
 * `PlatformDocument.morph`, as a same-document View Transition.
 *
 * Each subject is named for the transition (`we-morph-N`), and its two snapshots are drawn at
 * their own size inside a box that eases between the two (`object-fit: none`, clipped): the
 * transition's own default scales a snapshot to the box, which is the stretch this is here to stop.
 * Everything else is the page's root snapshot, which cross-fades: the template beside a panel taking
 * the window is laid out once, at its final width, and fades across rather than squeezing.
 *
 * CSS transitions stand down while it plays (`data-we-morphing`). The snapshot after is taken a
 * frame after `update`, and a lane or an inset still easing then would be caught part-way.
 */
function morphDocument(update: () => void, subjects: readonly MorphSubject[]): void {
  const doc = document as Document & {
    startViewTransition?: (update: () => void) => { finished: Promise<unknown> };
  };
  const reduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true ||
    doc.documentElement.dataset.weMotion === 'reduced';
  if (typeof doc.startViewTransition !== 'function' || reduced || doc.documentElement.hasAttribute(MORPHING_ATTR)) {
    update();
    return;
  }
  const named = subjects
    .map(
      (subject, i) => `${subject.selector} { view-transition-name: we-morph-${i}; }
::view-transition-old(we-morph-${i}), ::view-transition-new(we-morph-${i}) {
  width: 100%; height: 100%; object-fit: none; object-position: ${subject.anchor} top;
}`,
    )
    .join('\n');
  let sheet = document.getElementById(MORPH_SHEET) as HTMLStyleElement | null;
  if (!sheet) {
    sheet = document.createElement('style');
    sheet.id = MORPH_SHEET;
    document.head.appendChild(sheet);
  }
  sheet.textContent = `${named}
::view-transition-group(*) {
  animation-duration: var(--we-transition-300, 300ms);
  animation-timing-function: ease;
  overflow: clip;
}
::view-transition-old(*), ::view-transition-new(*) { animation-duration: var(--we-transition-300, 300ms); }
html[${MORPHING_ATTR}] *, html[${MORPHING_ATTR}] *::before, html[${MORPHING_ATTR}] *::after { transition: none !important; }`;
  const root = doc.documentElement;
  root.setAttribute(MORPHING_ATTR, '');
  const done = () => {
    root.removeAttribute(MORPHING_ATTR);
    if (sheet) sheet.textContent = '';
  };
  try {
    doc.startViewTransition(update).finished.then(done, done);
  } catch {
    done();
    update();
  }
}

function browserDocument(): PlatformDocument {
  const root = () => document.documentElement;
  const iconLink = () => document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  return {
    pickFileBytes: async (accept) => {
      const file = await pickFile(accept);
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    },
    setRootProperty: (name, value) => {
      if (value === null) root().style.removeProperty(name);
      else root().style.setProperty(name, value);
    },
    setRootAttribute: (name, value) => {
      if (value === null) root().removeAttribute(name);
      else root().setAttribute(name, value);
    },
    applyTheme: (theme, options) => applyThemeVars(root(), theme, options),
    setStyleSheet: (id, css) => {
      let element = document.getElementById(id) as HTMLStyleElement | null;
      if (!element) {
        element = document.createElement('style');
        element.id = id;
        document.head.appendChild(element);
      }
      element.textContent = css;
    },
    morph: (update, subjects) => morphDocument(update, subjects),
    readComputedStyle: (read, properties) => {
      if (!properties) return read(getComputedStyle(root()));
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none';
      for (const [name, value] of Object.entries(properties)) probe.style.setProperty(name, value);
      document.body.appendChild(probe);
      try {
        return read(getComputedStyle(probe));
      } finally {
        probe.remove();
      }
    },
    reveal: (id, options) => {
      const element = document.getElementById(id);
      element?.scrollIntoView({ behavior: 'smooth', block: options?.block ?? 'start' });
      return Boolean(element);
    },
    focusInto: (element) => {
      const root = element as Element | null | undefined;
      if (!root || root.closest('[inert]')) return false;
      const focusable = focusableWithin(root);
      const pick = focusable.find((f) => f.getAttribute('aria-selected') === 'true') ?? focusable[0];
      pick?.focus();
      return Boolean(pick);
    },
    postToFrames: (message, origins) => {
      // `we-iframe` draws its frame in its shadow root and posts through its own `postMessage`.
      let sent = 0;
      for (const frame of document.querySelectorAll<HTMLElement & { postMessage?: PostToFrame }>('we-iframe')) {
        const origin = originOf(frame.getAttribute('src'), window.location.href);
        if (!origin || !origins.includes(origin) || typeof frame.postMessage !== 'function') continue;
        frame.postMessage(message, origin);
        sent++;
      }
      return sent;
    },
    measure: (selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    },
    escape: (value) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : value),
    title: () => document.title,
    setTitle: (title) => {
      document.title = title;
    },
    iconHref: () => iconLink()?.getAttribute('href') ?? null,
    setIconHref: (href) => iconLink()?.setAttribute('href', href),
  };
}

/** A `BroadcastChannel` by name, where the browser has them. */
function browserChannel(name: string): PlatformChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(name);
  return {
    post: (message) => channel.postMessage(message),
    subscribe: (listener) => {
      const onMessage = (event: MessageEvent) => listener(event.data);
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
    close: () => channel.close(),
  };
}

/** The window is looked at while it is visible and focused; it is hidden on `pagehide`. */
function browserFocus(): PlatformFocus {
  return {
    hasFocus: () => document.visibilityState === 'visible' && document.hasFocus(),
    onFocusGained: (listener) => {
      const onVisibility = () => {
        if (document.visibilityState === 'visible') listener();
      };
      window.addEventListener('focus', listener);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('focus', listener);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    onHide: (listener) => {
      window.addEventListener('pagehide', listener);
      return () => window.removeEventListener('pagehide', listener);
    },
  };
}

/**
 * Put text on the clipboard, by whichever route this page has.
 *
 * The async clipboard API is **secure-context only**, so `navigator.clipboard` is simply absent on
 * a deployment served over plain HTTP at a LAN address — which is how WE is demonstrated, and the
 * one place a guest link can be generated at all. Every copy control in the app reported "Could not
 * copy the link" there, having caught a `TypeError` on `undefined.writeText` and reported it as a
 * clipboard failure. Same class of gap as `crypto.randomUUID`, and it fails the same way: invisibly
 * in development on localhost, which *is* a secure context.
 *
 * The fallback is a hidden textarea and `document.execCommand('copy')` — deprecated, universally
 * supported, and the only thing available outside a secure context. It must run inside the user
 * gesture that asked for it, which is where every caller already is.
 *
 * `@we/editor`'s `CodeViewer` had already solved this privately and keeps its own copy: the editor
 * does not depend on `@we/app-shell` and should not start, since dependencies point inward toward
 * the contract packages. The duplication is deliberate rather than missed — if a third consumer
 * appears outside the shell, this belongs in a package both can reach.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // A refused permission or a document that is not focused. The legacy path can still work, so
    // this falls through rather than reporting a failure the user could do nothing about.
  }
  return copyViaSelection(text);
}

function copyViaSelection(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  // Off-screen rather than hidden: the copy *is* a selection, and neither `display: none` nor
  // `visibility: hidden` can be selected.
  area.style.position = 'fixed';
  area.style.top = '-9999px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    // Selecting moved focus off whatever was pressed; put it back so the keyboard is not stranded.
    previous?.focus();
  }
}

export function createBrowserPlatform(): PlatformPort {
  return {
    storage: browserStorage(() => window.localStorage),
    sessionStorage: browserStorage(() => window.sessionStorage),
    location: () => {
      const { pathname, search, hash, origin, protocol } = window.location;
      return { pathname, search, hash, origin, protocol };
    },
    history: {
      push: (url) => window.history.pushState(null, '', url),
      replace: (url) => window.history.replaceState(null, '', url),
      back: () => window.history.back(),
    },
    reload: () => window.location.reload(),
    viewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
    matchMedia: (query) => {
      const list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
      return {
        matches: () => list?.matches ?? false,
        onChange: (listener) => {
          if (!list) return () => {};
          const onChange = (event: MediaQueryListEvent) => listener(event.matches);
          list.addEventListener('change', onChange);
          return () => list.removeEventListener('change', onChange);
        },
      };
    },
    listen: <K extends keyof PlatformEvents>(
      type: K,
      listener: (event: PlatformEvents[K]) => void,
      options?: { capture?: boolean },
    ) => {
      const capture = options?.capture ?? false;
      const handler = listener as EventListener;
      window.addEventListener(type, handler, capture);
      return () => window.removeEventListener(type, handler, capture);
    },
    // A picture drawn on a canvas at its new size and read back as PNG.
    images: canvasImageCodec,
    frame: (callback) => {
      if (typeof window.requestAnimationFrame !== 'function') {
        const timer = setTimeout(callback, 16);
        return () => clearTimeout(timer);
      }
      const handle = window.requestAnimationFrame(callback);
      return () => window.cancelAnimationFrame(handle);
    },
    document: browserDocument(),
    channel: browserChannel,
    focus: browserFocus(),
    copyText,
    // Each looked up when it is called rather than bound now, so a test's fake clock installed after
    // the platform was made still reaches it.
    timers: {
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
      setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
      clearInterval: (id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
    },
    now: () => Date.now(),
    elapsed: () => performance.now(),
    randomId: () => crypto.randomUUID(),
  };
}
