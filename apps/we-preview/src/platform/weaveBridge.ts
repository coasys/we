/**
 * Experiment (REAL-MOSS-DEMO.md): run this host as a Moss tool (applet) UI, in Moss's dev mode.
 *
 * Moss loads a dev tool's UI from `http://localhost:<uiPort>/?view=…#<msgpack iframe kind>`. The tool
 * asks its parent for the applet-iframe script and evaluates it (what `initializeHotReload()` in
 * `@theweave/api` does); that script installs `window.__WEAVE_API__` and the render info. Then
 * `weave.semTrees` is Moss's real semtree bus in the Moss renderer. No stand-in host.
 *
 * Which tool this server is, is chosen at start: `VITE_WEAVE_ROLE=we` (the WE app on the scope
 * backend) or `VITE_WEAVE_ROLE=poll-tool` (the poll tool). Unset = the ordinary preview host.
 */
import type { SemTreeServices } from '@ad4m-spec-local/moss';
import { decode } from '@msgpack/msgpack';
import { toUint8Array } from 'js-base64';

export type WeaveRole = 'we' | 'poll-tool';
export const WEAVE_ROLE = (import.meta.env.VITE_WEAVE_ROLE as WeaveRole | undefined) || undefined;

export interface WeaveConnection {
  semTrees: SemTreeServices;
  /** the applet hash as Moss's SemTreeStore names it (`sourceAppletId`) */
  appletId: string;
  /** `did:moss:<agent pubkey>`, the same for every tool of one Moss agent */
  agent: string;
}

type W = Window & {
  __WEAVE_API__?: { semTrees: SemTreeServices };
  __WEAVE_RENDER_INFO__?: { type: string; appletHash?: Uint8Array; appletClient?: { myPubKey: Uint8Array } };
};

/** Holochain's `encodeHashToBase64`: `u` + url-safe base64, no padding. */
export function hashB64(h: Uint8Array): string {
  let s = '';
  for (const b of h) s += String.fromCharCode(b);
  return 'u' + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function askParent<T>(request: unknown): Promise<T> {
  const kind = decode(toUint8Array(window.location.href.split('#')[1]));
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    // eslint-disable-next-line no-restricted-globals
    top!.postMessage({ request, source: kind }, '*', [channel.port2]);
    channel.port1.onmessage = (m) =>
      m.data.type === 'success' ? resolve(m.data.result as T) : reject(new Error(String(m.data.error)));
  });
}

let connection: Promise<WeaveConnection> | undefined;

/** Connect once. Must run before anything changes the URL (the script reads its query and hash). */
export function connectWeave(): Promise<WeaveConnection> {
  return (connection ??= (async () => {
    const w = window as W;
    if (!w.__WEAVE_RENDER_INFO__) {
      const ready = new Promise<void>((resolve) =>
        window.addEventListener('applet-iframe-ready', () => resolve(), { once: true }),
      );
      const script = await askParent<string>({ type: 'get-applet-iframe-script' });
      (0, eval)(script);
      if (!w.__WEAVE_RENDER_INFO__) await ready;
    }
    window.dispatchEvent(new CustomEvent('weave-client-connected'));
    const info = w.__WEAVE_RENDER_INFO__!;
    if (!info.appletHash || !info.appletClient) throw new Error(`not an applet view: ${info.type}`);
    return {
      semTrees: w.__WEAVE_API__!.semTrees,
      appletId: hashB64(info.appletHash),
      agent: `did:moss:${hashB64(info.appletClient.myPubKey)}`,
    };
  })());
}
