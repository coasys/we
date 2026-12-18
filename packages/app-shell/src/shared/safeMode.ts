/**
 * Safe mode — the way out of an interface that will not let you out.
 *
 * ## What it is for
 *
 * A template decides everything on screen, and a template can come from a stranger. One that hides
 * every way to another template, or one that hangs the page while it renders, leaves somebody with
 * no way back to an interface that works — and on the web, where a reload keeps the session, not
 * even a restart helps. Safe mode renders WE's own built-in templates and themes instead of
 * whatever was chosen, for this tab, until somebody leaves it. Nothing is changed or deleted; it is
 * a decision about what to draw, taken before anything a template wrote has run.
 *
 * ## Three doors, one room
 *
 * - **The address.** `?safe` on any WE address. Read here, once, before the first template is
 *   committed — which is what makes it impossible to subvert: nothing a template could do has run
 *   yet, and a `history.replaceState` later cannot undo a decision already taken. On the web the
 *   address bar is the one piece of the window a page cannot draw over.
 * - **A key.** Ctrl+Alt+Shift+S (⌘⌥⇧S on a Mac) reloads into it — see
 *   {@link installSafeModeShortcut}. For an interface that loads fine and offers no way out. Heard
 *   on the window in the capture phase, before anything a template rendered could see it.
 * - **A render that never finished.** {@link beginRender} writes "rendering this template" before a
 *   template mounts and {@link settleRender} clears it once the app has stayed responsive with it
 *   for a few seconds, or once it has been replaced. A page that hung or crashed clears nothing, so
 *   the record is still there at the next boot — and that boot starts in safe mode and says why.
 *   This is the door that actually rescues people: it needs nobody to know anything. Records name
 *   their tab, so a second tab opened while the first is still rendering does not mistake that
 *   for a hang — see {@link STALE_MS}.
 *
 * The desktop app's menu has a fourth door that opens the address above.
 *
 * ## Why per tab
 *
 * Kept in `sessionStorage` once decided, so navigating inside the app and reloading stay safe, and
 * a second tab opened normally is not. Leaving clears it and reloads.
 *
 * A composition decides once, before it builds the first store that draws anything, and hands the
 * answer to every store that asks — the theme store's library and the template store. Only an ON is
 * remembered for the tab, since an OFF remembered would outlive a reload that should find a hang, so
 * two readers deciding separately could disagree: a render begun between them reads as one that
 * died. Nothing is held in this module, so two compositions in one process each decide over their
 * own storage.
 */
import { createPersisted, parsedOr } from './persisted';
import type { PlatformPort } from './platform/port';

export type SafeModeReason = 'asked' | 'unfinished-render';

export interface SafeModeState {
  on: boolean;
  /** Why — `asked` for the address, the key or the menu; `unfinished-render` for the automatic one. */
  reason: SafeModeReason | null;
  /** For `unfinished-render`, the template that did not finish, as its id. */
  template: string;
}

/** The address parameter. Present with any value, or none. */
export const SAFE_MODE_PARAM = 'safe';
const SESSION_KEY = 'we.safeMode';
/** Templates whose render began and has not been seen to settle. Survives the page, by design. */
const RENDERING_KEY = 'we.rendering';
/** Which tab wrote a render record. Per tab, so it survives that tab reloading and nothing else. */
const TAB_KEY = 'we.tab';
/** How long a template must leave the app responsive before its render counts as finished. */
export const SETTLE_MS = 4000;
/**
 * How old another tab's unsettled record must be before it counts against this one.
 *
 * The records are in `localStorage`, which every tab of the origin shares, and a second tab opened
 * while the first is still inside its few seconds would otherwise read the first one's render as a
 * hang. A tab whose record is still there this long after it began has not run a timer in that
 * time, which is what a hang is — and is the case the desktop needs, where a relaunch is a new
 * session and the record of the hang was written by a tab that no longer exists.
 */
export const STALE_MS = 10_000;

/** One template, mid-render, in one tab. */
interface RenderRecord {
  id: string;
  tab: string;
  at: number;
}

const OFF: SafeModeState = { on: false, reason: null, template: '' };

/** What safe mode reaches of the platform: the address, both storages, the clock and the timers. */
export type SafeModePlatform = Pick<
  PlatformPort,
  'location' | 'history' | 'reload' | 'storage' | 'sessionStorage' | 'now' | 'timers' | 'listen' | 'focus'
>;

type Storages = Pick<PlatformPort, 'storage' | 'sessionStorage'>;

const isRecord = (r: unknown): r is RenderRecord => {
  if (!r || typeof r !== 'object') return false;
  const { id, tab, at } = r as { id?: unknown; tab?: unknown; at?: unknown };
  return typeof id === 'string' && typeof tab === 'string' && typeof at === 'number';
};

/** The render records every tab shares; none kept is the key taken away. */
const renders = (platform: Storages) =>
  createPersisted<RenderRecord[]>(
    platform.storage,
    RENDERING_KEY,
    (stored) => {
      const parsed = parsedOr(stored, []);
      return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
    },
    (records) => (records.length ? JSON.stringify(records) : null),
  );

/** What this tab remembers deciding, or null when it decided nothing yet (or it was left). */
const decided = (platform: Pick<Storages, 'sessionStorage'>) =>
  createPersisted<SafeModeState | null>(
    platform.sessionStorage,
    SESSION_KEY,
    // A record from something else under the same key is treated as not there.
    (stored) => parsedOr(stored, null) as SafeModeState | null,
    (state) => (state ? JSON.stringify(state) : null),
  );

function renderingNow(platform: Storages): RenderRecord[] {
  return renders(platform).read();
}
function setRendering(platform: Storages, records: RenderRecord[]): void {
  renders(platform).write(records);
}

/** This tab's id, made on first use and kept in `sessionStorage` so a reload is the same tab. */
function thisTab(platform: Storages): string {
  const kept = createPersisted(
    platform.sessionStorage,
    TAB_KEY,
    (stored) => stored ?? '',
    (tab) => tab,
  );
  let tab = kept.read();
  if (!tab) {
    tab = Math.random().toString(36).slice(2);
    kept.write(tab);
  }
  return tab;
}

/** Whether a record says a render died: this tab's own, or anybody's long enough ago. */
const unfinished = (record: RenderRecord, tab: string, now: number): boolean =>
  record.tab === tab || now - record.at > STALE_MS;

/**
 * Whether this page is in safe mode. A decision to be in it is remembered for the tab, so a reload
 * stays in it.
 *
 * Called once per composition, before any template is committed — `composeStores` makes it before
 * the stores that draw are built. Reads the address, then the tab's memory, then the record of a
 * render that never finished; strips `?safe` from the address so the app's own routing never sees it.
 */
export function decideSafeMode(
  platform: Pick<SafeModePlatform, 'location' | 'history' | 'storage' | 'sessionStorage' | 'now'>,
): SafeModeState {
  const { pathname, search, hash } = platform.location();
  const params = new URLSearchParams(search);
  if (params.has(SAFE_MODE_PARAM)) {
    params.delete(SAFE_MODE_PARAM);
    const rest = params.toString();
    try {
      platform.history.replace(pathname + (rest ? `?${rest}` : '') + hash);
    } catch {
      // A sandboxed frame may refuse. The parameter is harmless left in place.
    }
    return remember(platform, { on: true, reason: 'asked', template: '' });
  }

  const remembered = decided(platform).read();
  if (remembered?.on) return { on: true, reason: remembered.reason ?? 'asked', template: remembered.template ?? '' };

  const now = platform.now();
  const tab = thisTab(platform);
  const records = renderingNow(platform);
  const died = records.filter((record) => unfinished(record, tab, now));
  if (died.length) {
    // Cleared now, so leaving safe mode is a fresh start rather than straight back into it.
    setRendering(
      platform,
      records.filter((record) => !died.includes(record)),
    );
    return remember(platform, { on: true, reason: 'unfinished-render', template: died[died.length - 1].id });
  }

  return OFF;
}

function remember(platform: Storages, state: SafeModeState): SafeModeState {
  decided(platform).write(state);
  return state;
}

/** Reload into safe mode. What the key and the menu do. */
export function enterSafeMode(platform: Pick<SafeModePlatform, 'sessionStorage' | 'reload'>): void {
  decided(platform).write({ on: true, reason: 'asked', template: '' });
  platform.reload();
}

/** Leave safe mode and reload with what was chosen. */
export function leaveSafeMode(platform: Pick<SafeModePlatform, 'storage' | 'sessionStorage' | 'reload'>): void {
  decided(platform).write(null);
  const tab = thisTab(platform);
  setRendering(
    platform,
    renderingNow(platform).filter((record) => record.tab !== tab),
  );
  platform.reload();
}

/**
 * A template is about to be drawn. Recorded before it mounts, so a render that takes the page down
 * with it leaves the record behind. Returns the settle, for whoever mounted it to call when it goes.
 * Not called in safe mode, where nothing a stranger wrote is drawn.
 */
export function beginRender(
  platform: Pick<SafeModePlatform, 'storage' | 'sessionStorage' | 'now' | 'timers'>,
  templateId: string,
  settleAfter = SETTLE_MS,
): () => void {
  if (!templateId) return () => {};
  const own = thisTab(platform);
  const others = renderingNow(platform).filter((record) => !(record.id === templateId && record.tab === own));
  setRendering(platform, [...others, { id: templateId, tab: own, at: platform.now() }]);
  const timer = platform.timers.setTimeout(() => settleRender(platform, templateId), settleAfter);
  return () => {
    platform.timers.clearTimeout(timer);
    settleRender(platform, templateId);
  };
}

/** The template rendered and the app stayed responsive — or it was replaced, which also needs a live page. */
export function settleRender(platform: Storages, templateId: string): void {
  const own = thisTab(platform);
  const records = renderingNow(platform);
  const kept = records.filter((record) => !(record.id === templateId && record.tab === own));
  if (kept.length !== records.length) setRendering(platform, kept);
}

/**
 * The page is going away with JavaScript still running — a reload, a close, a navigation. Whatever
 * this tab was mid-render did not hang it, so it is not a reason to start in safe mode next time.
 * Only this tab's: another tab may be in the middle of a render of its own.
 */
export function installRenderSettleOnExit(
  platform: Pick<SafeModePlatform, 'storage' | 'sessionStorage' | 'focus'>,
): () => void {
  return platform.focus.onHide(() => {
    const tab = thisTab(platform);
    setRendering(
      platform,
      renderingNow(platform).filter((record) => record.tab !== tab),
    );
  });
}

/** The key, as a predicate: Ctrl+Alt+Shift+S, or ⌘⌥⇧S. `code` rather than `key`, which ⌥ changes. */
export function isSafeModeChord(event: KeyboardEvent): boolean {
  return event.code === 'KeyS' && event.altKey && event.shiftKey && (event.ctrlKey || event.metaKey);
}

/**
 * Listen for the key. On the window, in the capture phase, so it is heard before anything a
 * template rendered — a focused field, a component stopping propagation — can see the event.
 * Pressed in safe mode (`safe`), it is swallowed and does nothing more.
 */
export function installSafeModeShortcut(
  platform: Pick<SafeModePlatform, 'listen' | 'sessionStorage' | 'reload'>,
  safe: SafeModeState,
  onPress: () => void = () => enterSafeMode(platform),
): () => void {
  return platform.listen(
    'keydown',
    (event) => {
      if (!isSafeModeChord(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (safe.on) return;
      onPress();
    },
    { capture: true },
  );
}
