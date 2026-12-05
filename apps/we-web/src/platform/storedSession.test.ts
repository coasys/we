/**
 * The check that stands between a guest link and somebody's real identity.
 *
 * Every case here was previously answered `false`, because the probe named the keys without the
 * version prefix ad4m-connect has written since April 2023. That is the reason the tests are
 * written against *prefixed* keys throughout, with the unprefixed spelling covered only as the
 * legacy case: a test built on the shape the bug assumed would have passed while the bug was live.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { hasBrowserModeSession, hasStoredSession, storedGuestHost } from './storedSession';

const V = '0.13.0-test-interpretation-2/';
const HOST = 'https://node.example.org';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
}

function useStorage(store: unknown): void {
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
}

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  useStorage(storage);
});

describe('hasBrowserModeSession', () => {
  it('is false with nothing stored', () => {
    expect(hasBrowserModeSession()).toBe(false);
  });

  it('is true when ad4m-connect stored the browser choice without a prefix', () => {
    storage.setItem('ad4m-mode', 'browser');
    expect(hasBrowserModeSession()).toBe(true);
  });

  it('is true when stored under a version prefix, as ad4m-connect writes it', () => {
    storage.setItem(`${V}ad4m-mode`, 'browser');
    expect(hasBrowserModeSession()).toBe(true);
  });

  it('is false when the mode value is not "browser"', () => {
    storage.setItem(`${V}ad4m-mode`, 'node');
    expect(hasBrowserModeSession()).toBe(false);
  });
});

describe('hasStoredSession', () => {
  it('is false with nothing stored', () => {
    expect(hasStoredSession()).toBe(false);
  });

  it('treats a stored browser mode choice as an existing session', () => {
    // A user who chose "Run ADAM in this browser" has an agent in this browser. Opening an
    // invite link must not replace it with a guest identity. The token is empty in browser mode,
    // so the token-based branch alone would miss them and send them through createGuestConnector.
    storage.setItem(`${V}ad4m-mode`, 'browser');
    expect(hasStoredSession()).toBe(true);
  });

  it('invite + reload: a browser-mode session survives a reload that also carries a guest invite', () => {
    // Scenario: user chose browser mode, got their WE home, then someone pastes them a /join URL.
    // On reload, parseGuestParams fires. hasStoredSession must still return true so the guest
    // connector is skipped and the browser-mode agent is reconnected, not replaced.
    storage.setItem(`${V}ad4m-mode`, 'browser');
    // No token: browser mode has none.
    expect(hasStoredSession()).toBe(true); // invite is ignored, browser agent reconnects
  });

  it('finds a real session written under the version prefix', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    storage.setItem(`${V}ad4m-url`, HOST);
    expect(hasStoredSession()).toBe(true);
  });

  it('finds a real session written without a prefix, as older builds wrote it', () => {
    storage.setItem('ad4m-token', 'tok');
    storage.setItem('ad4m-url', HOST);
    expect(hasStoredSession()).toBe(true);
  });

  it('does not count a guest session this flow created', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    storage.setItem(`${V}ad4m-url`, HOST);
    storage.setItem(`${V}ad4m-guest-email-${HOST}`, 'guest-abc@flux.demo');
    expect(hasStoredSession()).toBe(false);
  });

  it('normalises the host the same way ad4m-connect does when it writes the marker', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    storage.setItem(`${V}ad4m-url`, `${HOST.toUpperCase()}///`);
    storage.setItem(`${V}ad4m-guest-email-${HOST}`, 'guest-abc@flux.demo');
    expect(hasStoredSession()).toBe(false);
  });

  it('counts a token with no url at all — nothing says it is a guest', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    expect(hasStoredSession()).toBe(true);
  });

  it('ignores an empty token', () => {
    storage.setItem(`${V}ad4m-token`, '');
    storage.setItem(`${V}ad4m-url`, HOST);
    expect(hasStoredSession()).toBe(false);
  });

  it('does not let a guest marker under one version excuse a session under another', () => {
    storage.setItem('0.12.0/ad4m-token', 'real');
    storage.setItem('0.12.0/ad4m-url', HOST);
    storage.setItem(`${V}ad4m-guest-email-${HOST}`, 'guest-abc@flux.demo');
    expect(hasStoredSession()).toBe(true);
  });

  it('is false when localStorage throws, as it does in some privacy configurations', () => {
    useStorage(
      new Proxy(
        {},
        {
          get() {
            throw new Error('access denied');
          },
        },
      ),
    );
    expect(hasStoredSession()).toBe(false);
  });
});

describe('storedGuestHost', () => {
  /*
    The inverse question, and the one a *reload* has to ask. `BackendInitResult.guest` lives as long
    as the tab, and `BootController` rewrites the URL — so every load after the first comes through
    the ordinary connector, which knew nothing about guests and treated one as a local user.
  */
  it('is null with nothing stored', () => {
    expect(storedGuestHost()).toBeNull();
  });

  it('names the host when the live session is a guest one', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    storage.setItem(`${V}ad4m-url`, HOST);
    storage.setItem(`${V}ad4m-guest-email-${HOST}`, 'guest-abc@flux.demo');
    expect(storedGuestHost()).toBe(HOST);
  });

  it('is null for a real session, which is exactly when hasStoredSession is true', () => {
    storage.setItem(`${V}ad4m-token`, 'tok');
    storage.setItem(`${V}ad4m-url`, HOST);
    expect(storedGuestHost()).toBeNull();
    expect(hasStoredSession()).toBe(true);
  });

  it('never answers yes to both, whichever prefix the credentials are under', () => {
    // The two are built from the same parts precisely so they cannot disagree about what a guest
    // session looks like.
    storage.setItem('ad4m-token', 'tok');
    storage.setItem('ad4m-url', HOST);
    storage.setItem(`ad4m-guest-email-${HOST}`, 'guest-abc@flux.demo');
    expect(storedGuestHost()).toBe(HOST);
    expect(hasStoredSession()).toBe(false);
  });
});
