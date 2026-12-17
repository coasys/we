/**
 * The phone's base host: the identity is the `DeviceKey` plugin's (its custody, `phoneCustody.ts`), and
 * a session is had with the device key from a host the person added (Settings → Devices, or at the
 * connection choice by its address or from the hosting index's list). That is the one way in: the
 * phone is signed in to a host with its key, never with an email and a password, so a host that does
 * not know the key refuses it and the person is told so at the choice.
 *
 * The first run's three doors all open here: "Create new identity" makes one with its 12 words and
 * keeps its master key on this phone, "Link to another device" joins one by a device's offer, and
 * "Restore with recovery phrase" brings one back. Every step leaves for the phone's identity page
 * (`apps/we-mobile/src/identity`), the only place a secret is shown or typed, and the app boots again
 * when that page sends the person back.
 */
import {
  type BackendConnector,
  type BaseConnection,
  type BaseHost,
  type BaseHostEntry,
  type BaseHostList,
  type BaseIdentitySource,
  DEFAULT_HOSTING_INDEX,
  type DirectoryDeps,
  parseHostAddress,
  problemWords,
  readHostDirectory,
} from '@we/app-shell/shared';
import { readCustody } from '@we/backend-ad4m';

import type { DeviceKeyPlugin, LinkedDeviceKey } from './deviceKey';
import {
  createDeviceKeyConnector,
  type DeviceKeyConnectorDeps,
  isUnreachable,
  KeyLoginRefused,
  KeyLoginUnreachable,
} from './deviceKeyConnector';
import { addHostAddress, joinDeclined, readHosts, removeHostAddress } from './keyHost';
import { browserNav, identityPageUrl, type PageNav, phoneCustodyHost } from './phoneCustody';

/** What the phone host is built from; the tests pass their own. */
export interface PhoneHostDeps {
  plugin: DeviceKeyPlugin;
  /** The hosts the person added; the app's localStorage list by default. */
  hosts?: BaseHostList;
  joinDeclined?: () => boolean;
  nav?: PageNav;
  online?: () => boolean;
  /** How the key login is made; `createDeviceKeyConnector` with the phone's own parts by default. */
  keyConnector?: (deps: DeviceKeyConnectorDeps) => BackendConnector;
  /** What reads the hosting index: the page's `fetch` and timers by default. */
  directory?: DirectoryDeps;
  /** The hosting index's address; the build network's by default. */
  index?: string;
}

/** The phone's identity, read from its plugin, and its three doors to the identity page. */
export function phoneIdentitySource(
  plugin: DeviceKeyPlugin,
  nav: PageNav = browserNav,
  declined: () => boolean = joinDeclined,
): BaseIdentitySource {
  const custody = phoneCustodyHost(plugin, nav);
  return {
    state: async () => {
      const state = await custody.publicState();
      // A store it could not read says nothing of whether there is an identity: a read that failed,
      // which the base app says and reads again, not "none" and the first run.
      if (state.did === null && state.blocked) throw new Error(state.blocked);
      return readCustody(state);
    },
    doors: {
      make: { step: { kind: 'create' } },
      link: { step: { kind: 'join' } },
      words: { step: { kind: 'restore' } },
    },
    open(step) {
      if (step.kind === 'join') {
        nav.assign(identityPageUrl('join', nav.here()));
        // The page is left; the app boots again when the identity page sends the person back.
        return new Promise(() => {});
      }
      return custody.open(step);
    },
    // "Not now" on the phone's own join page is the same answer as "Skip for now" here.
    skipped: declined,
  };
}

/**
 * What the list calls a host: its host and path, which is what a person typed. The path stays: two
 * hosts behind one server (`host.example/team-a`, `host.example/team-b`) must read apart.
 */
export function hostEntry(address: string): BaseHostEntry {
  let name = address;
  try {
    const url = new URL(address);
    name = url.host + url.pathname.replace(/\/+$/, '');
  } catch {
    // Only http(s) URLs are listed; the whole of one is still a fair name.
  }
  return { address, name };
}

/** The hosts as the app's localStorage keeps them (`keyHost.ts`). */
export const storedHosts: BaseHostList = {
  list: () => Promise.resolve(readHosts().map(hostEntry)),
  add: (address) => Promise.resolve().then(() => hostEntry(addHostAddress(address))),
  remove: (address) => Promise.resolve().then(() => removeHostAddress(address)),
};

/** A host the person added, as a connection: the executor the phone's key logs in to there. */
export function keyHostConnection(entry: BaseHostEntry): BaseConnection {
  return {
    // The host's address is its id: the choice is remembered by it, and a login goes to it.
    id: entry.address,
    kind: 'key-host',
    label: entry.name,
    detail: 'Signs in automatically',
  };
}

/** What a host that signs in with a device key is built from: a phone's or a linked browser's. */
export interface KeyHostDeps extends Omit<PhoneHostDeps, 'plugin'> {
  plugin: LinkedDeviceKey;
  kind: 'phone' | 'browser';
  identity: BaseIdentitySource;
}

/**
 * A base host whose one way in is the device key: the hosts the person added, the hosting index, and a
 * key login to the one picked. The phone and a linked browser differ in their identity source and
 * their `kind`, and in nothing else here.
 */
export function keyBaseHost(deps: KeyHostDeps): BaseHost {
  const hosts = deps.hosts ?? storedHosts;
  const nav = deps.nav ?? browserNav;
  const online = deps.online ?? (() => globalThis.navigator?.onLine ?? true);
  const makeKeyConnector = deps.keyConnector ?? createDeviceKeyConnector;
  return {
    kind: deps.kind,
    identity: deps.identity,
    hosts,
    hosted: {
      directory: () =>
        readHostDirectory(
          deps.index ?? DEFAULT_HOSTING_INDEX,
          deps.directory ?? {
            fetch: (input, init) => fetch(input, init),
            timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as never) },
          },
        ),
      async addByAddress(typed) {
        const parsed = parseHostAddress(typed);
        if (parsed.problem) throw new Error(problemWords(parsed.problem, typed));
        return keyHostConnection(await hosts.add(parsed.address));
      },
    },
    connections: async () => (await hosts.list()).map(keyHostConnection),
    // A login goes to the host that was picked (its id is its address), whichever one the join page
    // last remembered.
    connector: (connection) =>
      Promise.resolve(makeKeyConnector({ plugin: () => deps.plugin, keyHost: () => connection.id, nav })),
    isUnreachable: (error) => error instanceof KeyLoginUnreachable || isUnreachable(error, online()),
    // The key login not made (the key not known there, revoked): back to the choice, where another
    // host can be picked or added.
    isRefused: (error) => error instanceof KeyLoginRefused,
    online,
  };
}

export function phoneBaseHost(deps: PhoneHostDeps): BaseHost {
  const nav = deps.nav ?? browserNav;
  const declined = deps.joinDeclined ?? joinDeclined;
  return keyBaseHost({ ...deps, kind: 'phone', identity: phoneIdentitySource(deps.plugin, nav, declined) });
}
