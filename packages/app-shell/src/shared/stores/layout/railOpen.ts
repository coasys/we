/**
 * Whether somebody has pinned the app's rail open, on this device — `LayoutStore.railOpen`.
 *
 * A preference about one's own window, so kept on the device and never in a link: the same tier
 * `$localState`'s `persist` is. The app's frame reads it (`declareAppFrame`'s `open`), so a rail
 * pinned open on a wide window takes its room and the page and the docks beside it move over. Below
 * the `sm` breakpoint the rail opens over the page from its menu button instead, and this is not read.
 */
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { createPersisted } from '../../persisted';
import type { PlatformStorage } from '../../platform/port';

export const RAIL_OPEN_KEY = 'we-local:layout.railOpen';

export interface RailOpen {
  /** Whether the rail is pinned open on a wide window. */
  railOpen: Accessor<boolean>;
  /** Pin it open, or let it shut. */
  setRailOpen: (open: boolean) => void;
}

export function createRailOpen({ signal }: Pick<ReactivityPort, 'signal'>, storage: PlatformStorage): RailOpen {
  const stored = createPersisted(
    storage,
    RAIL_OPEN_KEY,
    (raw) => raw === 'true',
    (open) => (open ? 'true' : null),
  );
  const [railOpen, setOpen] = signal(stored.read());
  return {
    railOpen,
    setRailOpen: (open: boolean) => {
      const next = open === true;
      setOpen(next);
      stored.write(next);
    },
  };
}
