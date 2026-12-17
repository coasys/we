/**
 * The device key of a browser: the one `DeviceKey` interface WE's web build reads, answered by the
 * phone's native plugin inside the phone app and by `@coasys/browser-custody` in a browser.
 *
 * A browser is always a *linked device* of an identity made in the Coasys app on a phone or a
 * computer. It keeps a device key and an enc key (sealed at rest in this origin's IndexedDB), and
 * never a master key, so what it answers is {@link LinkedDeviceKey}: joining by an offer, signing a
 * key login, and reading the identity. The package is a wasm module, so it is loaded lazily and
 * only where nothing native answers: a phone, a desktop shell and every page that never links a
 * browser never fetch it.
 *
 * The identity store it talks to is the build's own (`__WE_IDENTITY_STORE__`, from
 * `scripts/seed-vite.mjs`: staging and dev share the staging store, production has its own).
 */
import { type DeviceKeyPlugin, deviceKeyPlugin, type LinkedDeviceKey } from './deviceKey';

/** An identity store: where it is, and the keys that sign its heads. */
export interface IdentityStoreConfig {
  url: string;
  keys: string[];
}

declare const __WE_IDENTITY_STORE__: IdentityStoreConfig | null | undefined;

/** The identity store this build is for; `null` for a build with no store keys to trust. */
export function buildIdentityStore(): IdentityStoreConfig | null {
  return typeof __WE_IDENTITY_STORE__ === 'undefined' ? null : (__WE_IDENTITY_STORE__ ?? null);
}

/** What a page needs to keep a device key, as `browserKeyProblem` reads it; the tests pass their own. */
export interface BrowserEnv {
  isSecureContext?: boolean;
  indexedDB?: unknown;
  crypto?: { subtle?: unknown };
  WebAssembly?: unknown;
}

/**
 * Why this page cannot keep a device key, in words a person reads; `null` when it can. The key is
 * sealed with WebCrypto and kept in IndexedDB, which a page has only in a secure context (https, or
 * `localhost`); the module is WebAssembly.
 */
export function browserKeyProblem(
  store: IdentityStoreConfig | null = buildIdentityStore(),
  env: BrowserEnv = globalThis,
): string | null {
  if (!store) return 'This build of Coasys can’t link a browser yet. Use the Coasys app.';
  if (!env.isSecureContext || !env.crypto?.subtle || !env.indexedDB || !env.WebAssembly) {
    return 'This browser can’t keep a device key here. Open Coasys over https in a current browser.';
  }
  return null;
}

type Custody = typeof import('@coasys/browser-custody');

/** What `linkedDeviceKey` is made from; the tests pass their own. */
export interface LinkedDeviceKeyParts {
  /** The phone's plugin, when this page runs in the phone app. */
  native?: () => DeviceKeyPlugin | null;
  store?: IdentityStoreConfig | null;
  env?: BrowserEnv;
  /** Loads `@coasys/browser-custody`: a dynamic import, so its wasm is fetched only when asked for. */
  load?: () => Promise<Pick<Custody, 'openDeviceKey'>>;
}

/**
 * The device key this page has: the phone's plugin when there is one, else a browser's, else
 * `null`. Never throws: a browser that cannot open its key file answers `null`, as a browser with no
 * key does, so the page goes on as an unlinked one rather than not at all.
 */
export async function createLinkedDeviceKey(parts: LinkedDeviceKeyParts = {}): Promise<LinkedDeviceKey | null> {
  const native = (parts.native ?? (() => deviceKeyPlugin()))();
  if (native) return native;
  const store = parts.store === undefined ? buildIdentityStore() : parts.store;
  if (browserKeyProblem(store, parts.env)) return null;
  try {
    const { openDeviceKey } = await (parts.load ?? (() => import('@coasys/browser-custody')))();
    return await openDeviceKey({ storeUrl: store!.url, storeKeys: store!.keys });
  } catch (error) {
    console.error('[WE] Could not open this browser’s device key:', error);
    return null;
  }
}

let opened: Promise<LinkedDeviceKey | null> | undefined;

/**
 * The page's device key, opened once: the key file is one per origin, and every part of the page
 * (the host choice, the key login, Settings) shares the one it opened.
 */
export function linkedDeviceKey(): Promise<LinkedDeviceKey | null> {
  return (opened ??= createLinkedDeviceKey());
}

/** Whether a device key is the phone's plugin (it has the master-key calls), not a browser's. */
export function isPhonePlugin(key: LinkedDeviceKey): key is DeviceKeyPlugin {
  return typeof (key as Partial<DeviceKeyPlugin>).takeMaster === 'function';
}
