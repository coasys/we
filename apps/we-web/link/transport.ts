/**
 * The browser's link page as an `IdentityTransport`: the shared identity window's screens for joining
 * an identity, made from this browser's device key.
 *
 * A browser is always a *linked device*, so this transport does the join and nothing else: paste (or
 * scan) the offer a device of the identity shows, name this browser, check the code, wait until the
 * device lets this browser in, done. It makes no identity, restores none, and adds no device: those
 * are the Coasys app's, on a phone or a computer that keeps the master key. The join itself is the
 * phone's (`@we/identity-window/join`); only what is around it is the browser's.
 */
import type { IdentityTransport, Screen, StepInput } from '@we/identity-window';
import { createJoin, reason } from '@we/identity-window/join';

import type { LinkedDeviceKey } from '../src/platform/deviceKey';

/** How the page ended, which it hands back to WE. */
export type LinkOutcome = 'done' | 'cancelled' | 'failed';

/** What a browser's key is called in the device list until the person names it. */
export const DEFAULT_NAME = 'Browser';

/** Said on the code card when the browser keeps its key in software: that is every browser. */
export const SOFTWARE_KEY =
  'This browser keeps your sign-in key in its own storage, not in secure hardware. Anyone who can use this browser profile could use it.';

export interface BrowserTransportDeps {
  key: LinkedDeviceKey;
  /** Leaves the page; WE starts again. */
  leave(outcome: LinkOutcome): void;
  /** Reads a QR code with the camera; absent where this browser cannot, and the window offers only the field. */
  scan?: (prefix: string) => Promise<string | null>;
  /** The name suggested for this browser. */
  name?: string;
}

/** The transport, and what the page calls when it goes without Cancel or Done. */
export interface BrowserTransport extends IdentityTransport {
  gone(): Promise<void>;
}

export function browserTransport(deps: BrowserTransportDeps): BrowserTransport {
  const { key } = deps;
  const name = deps.name ?? DEFAULT_NAME;
  let cancelled = false;
  /** The last screen's name only. */
  let last: Screen['screen'] | null = null;
  /** The offer link the person gave, held until they have named this browser. */
  let offered: string | null = null;
  const join = createJoin(
    key,
    {
      unprotected: SOFTWARE_KEY,
      alreadyLinked: 'This browser is already linked.',
      keyFallback: 'a new browser key',
    },
    () => cancelled,
  );

  async function advance(input: StepInput): Promise<Screen> {
    switch (input.kind) {
      case 'offer':
        // The name goes with the claim, so it is asked before the claim is posted.
        offered = input.link;
        return { screen: 'name-device', name };
      case 'name-device': {
        const link = offered;
        if (!link) return { screen: 'enter-offer', error: null };
        const screen = await join.offer(link, input.name?.trim() || name);
        // A refused offer is shown again with its reason, and the person can give another.
        if (screen.screen === 'enter-offer') offered = null;
        return screen;
      }
      case 'wait-join':
        return join.wait();
      default:
        return {
          screen: 'failed',
          message: 'A browser can only be linked here. Make other changes in the Coasys app.',
        };
    }
  }

  const guarded = async (call: () => Promise<Screen>): Promise<Screen> => {
    let screen: Screen;
    try {
      screen = await call();
    } catch (error) {
      screen = { screen: 'failed', message: reason(error) };
    }
    last = screen.screen;
    return screen;
  };

  async function leaving(outcome: LinkOutcome, drawn: Promise<void>): Promise<void> {
    await drawn;
    deps.leave(outcome);
  }

  return {
    deviceNoun: 'browser',
    start: () => guarded(() => join.begin()),
    step: (input) => guarded(() => advance(input)),
    async cancel(drawn) {
      cancelled = true;
      // A claim stays in the key file until the store ends it, so Cancel drops it: or the next link
      // would open the same old code. A joined identity is never touched.
      await join.cancel();
      await leaving('cancelled', drawn);
      return null;
    },
    finish: (drawn) => leaving(last === 'failed' ? 'failed' : 'done', drawn),
    async gone() {
      cancelled = true;
    },
    ...(deps.scan ? { scan: deps.scan } : {}),
  };
}
