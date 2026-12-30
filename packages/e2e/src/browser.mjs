/**
 * Chrome as a person's devices: a browser context is a browser profile — one device — and a page in
 * it is one of that device's tabs. Two pages in one context share its `localStorage` (where the
 * device id lives) and its `BroadcastChannel`s; two contexts share nothing.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from 'playwright-core';

import { artifactsDir, nextRpcFile, saveArtifact, withoutSecrets } from './artifacts.mjs';
import { chromePath } from './env.mjs';

/**
 * Chrome (`chromePath()`), headless, with a fake camera and microphone. `fakeAudio` names a WAV file
 * the fake microphone plays instead of its beep: 16 kHz mono PCM is what transcription hears best.
 */
export async function launchBrowser({ fakeAudio, headless = true } = {}) {
  return chromium.launch({
    executablePath: chromePath(),
    headless,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      ...(fakeAudio ? [`--use-file-for-fake-audio-capture=${fakeAudio}`] : []),
    ],
  });
}

/**
 * One device: a browser profile signed in as `account`, through the boot session an embedding host
 * hands WE (`window.__WE_AD4M_SESSION`, read once and never stored). Pages opened from it with `tab(label)` are that device's tabs, and what they
 * log to the console is kept in `logs`.
 *
 * When `AD4M_DEVTOOLS_INJECT` names the AD4M DevTools page script (`page-inject.js`), every page of
 * the device records its AD4M RPC calls, and the record is written to `<artifacts>/rpc/` (see
 * `rpcTrace`). `artifacts` is the suite's artifacts directory; else `artifactsDir()` chooses one.
 */
export async function device(
  browser,
  executor,
  account,
  { name, viewport = { width: 1280, height: 860 }, artifacts } = {},
) {
  const context = await browser.newContext({ viewport });
  await context.grantPermissions(['camera', 'microphone']);
  await context.addInitScript(
    ([url, token]) => {
      window.__WE_AD4M_SESSION = { url, token };
    },
    [executor.url, account.token],
  );
  // Every peer connection a page makes, so a test can ask whether a tab still holds one.
  await context.addInitScript(() => {
    const Native = window.RTCPeerConnection;
    if (!Native) return;
    const made = [];
    window.__wePeerConnections = made;
    window.RTCPeerConnection = class extends Native {
      constructor(...args) {
        super(...args);
        made.push(this);
      }
    };
  });
  const deviceName = name ?? account.label;
  const inject = process.env.AD4M_DEVTOOLS_INJECT;
  const trace = inject ? await rpcTrace(context, deviceName, inject, artifacts) : null;
  const logs = [];
  const tab = async (label) => {
    const page = await context.newPage();
    const tag = `${deviceName}/${label}`;
    page.on('console', (msg) => logs.push(`[${tag}] ${msg.type()}: ${msg.text()}`));
    page.on('pageerror', (err) => logs.push(`[${tag}] pageerror: ${err.message}`));
    trace?.watch(page, label);
    return page;
  };
  return {
    name: deviceName,
    context,
    tab,
    logs,
    saveRpc: async () => (trace ? trace.save() : 0),
    close: () => context.close(),
  };
}

/** The default artifacts directory of a process that is given none: one, so every device writes to it. */
let defaultArtifacts;

/** How long a save waits for a page to give its calls. */
const SAVE_TIMEOUT_MS = 5_000;

/**
 * Records the AD4M RPC calls of every page of `context`. The DevTools script is a context init script,
 * so it runs before the app's scripts in every page and document. It wraps `WebSocket` and keeps the
 * calls in `window.__AD4M_DEVTOOLS__`, and that state goes with the document. So a trace is saved:
 *
 * - when a document goes away (`beforeunload`: a navigation or a reload) — one file for each document;
 * - when the page or the context is closed with `page.close()` or `context.close()`, before it goes;
 * - when `saveRpc()` is called.
 *
 * A file is `<artifacts>/rpc/<device>-<tab>.json`, numbered on so it replaces no other trace (`nextRpcFile`), in the export format of the
 * DevTools extension, with every URL's query and every secret-named value removed (`withoutSecrets`). A document that made no AD4M
 * call writes no file. Closing the browser without closing the device first can lose the last document.
 */
async function rpcTrace(context, deviceName, injectPath, artifacts) {
  const script = readFileSync(injectPath, 'utf8');
  if (!artifacts && !defaultArtifacts) {
    defaultArtifacts = artifactsDir();
    console.log(`e2e: AD4M call traces go to ${join(defaultArtifacts, 'rpc')}`);
  }
  const dir = join(artifacts ?? defaultArtifacts, 'rpc');
  mkdirSync(dir, { recursive: true });
  /** page → { label, file }; `file` is the trace of the page's current document, chosen at its first write. */
  const tabs = new Map();
  let unlabelled = 0;

  const write = (entry, json) => {
    let state;
    try {
      state = JSON.parse(json);
    } catch {
      return false;
    }
    if (!state?.operations?.length) return false;
    const exported = {
      operations: state.operations,
      subscriptions: state.subscriptions,
      subscriptionUpdates: state.subscriptionUpdates,
      notifications: state.notifications,
      performance: state.performance,
      getterTraces: state.getterTraces,
      languages: state.languages,
      timestamp: Date.now(),
    };
    entry.file ??= nextRpcFile(dir, deviceName, entry.label);
    return saveArtifact(entry.file, `${JSON.stringify(withoutSecrets(exported), null, 2)}\n`);
  };

  // A document tells the harness its state as it goes away; Playwright delivers the call in order.
  await context.exposeBinding('__weSaveRpc', ({ page }, json) => {
    const entry = tabs.get(page);
    if (!entry) return;
    // A document that made no call writes nothing and takes no number: the blank page a tab opens with.
    if (write(entry, json)) entry.file = undefined;
  });
  await context.addInitScript(script);
  await context.addInitScript(() => {
    // `beforeunload`, not `pagehide`: Chrome drops a binding call made from `pagehide` of a document that is leaving.
    window.addEventListener('beforeunload', () => {
      const devtools = window.__AD4M_DEVTOOLS__;
      if (devtools) window.__weSaveRpc(JSON.stringify(devtools.getState()));
    });
  });

  const savePage = async (page) => {
    const entry = tabs.get(page);
    if (!entry || page.isClosed()) return false;
    // Best-effort: a page that does not answer in time keeps no trace, and never holds up its close.
    let timer;
    const json = await Promise.race([
      page
        .evaluate(() => (window.__AD4M_DEVTOOLS__ ? JSON.stringify(window.__AD4M_DEVTOOLS__.getState()) : null))
        .catch(() => null),
      new Promise((done) => (timer = setTimeout(done, SAVE_TIMEOUT_MS, null))),
    ]);
    clearTimeout(timer);
    return json ? write(entry, json) : false;
  };
  const save = async () => (await Promise.all([...tabs.keys()].map(savePage))).filter(Boolean).length;

  const closeContext = context.close.bind(context);
  context.close = async (options) => {
    await save();
    return closeContext(options);
  };

  return {
    save,
    watch(page, label) {
      tabs.set(page, { label: label || String((unlabelled += 1)), file: undefined });
      const closePage = page.close.bind(page);
      page.close = async (options) => {
        await savePage(page);
        return closePage(options);
      };
    },
  };
}

/** How many of a page's peer connections are not closed. */
export function openConnections(page) {
  return page.evaluate(() => (window.__wePeerConnections ?? []).filter((pc) => pc.connectionState !== 'closed').length);
}

/**
 * What a page is sending on each of its open peer connections: per connection, its state and, per
 * sender, the kind of its track and whether that track is enabled and live. A sender whose track is
 * null sends nothing; one whose track is `enabled: false` sends silence or black.
 */
export function sentTracks(page) {
  return page.evaluate(() =>
    (window.__wePeerConnections ?? []).map((pc) => ({
      state: pc.connectionState,
      senders: pc
        .getSenders()
        .map((s) =>
          s.track
            ? { kind: s.track.kind, enabled: s.track.enabled, live: s.track.readyState === 'live' }
            : { kind: null },
        ),
    })),
  );
}

/**
 * The page's video elements showing a stream, each with how many frames it decoded over `ms`.
 * Shadow roots included: the call's tiles sit inside components.
 */
export function videoFlow(page, ms = 2_000) {
  return page.evaluate(async (ms) => {
    const videos = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'VIDEO' && el.srcObject) videos.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    const frames = () => videos.map((v) => v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0);
    const before = frames();
    await new Promise((done) => setTimeout(done, ms));
    return frames().map((n, i) => ({ width: videos[i].videoWidth, frames: n - before[i] }));
  }, ms);
}
