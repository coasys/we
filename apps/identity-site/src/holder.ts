import type { BrowserKeyVault } from './browserKey';
import type { MasterVault } from './masterVault';

/** Where a browser keeps a key of an identity: the sealed master key, or its own key from a link. */
export interface Holders {
  master: Pick<MasterVault, 'load' | 'next'>;
  linked: Pick<BrowserKeyVault, 'load'>;
}

/** What this browser holds: `phone` for the master key (or a change of it on its way), `linked` for a key of its own. */
export type Holds = 'phone' | 'linked' | 'nothing';

/** A browser that cannot answer (no storage) holds nothing. */
export async function holds({ master, linked }: Holders): Promise<Holds> {
  const found = <T>(read: Promise<T>) => read.catch(() => undefined);
  if ((await found(master.load())) || (await found(master.next()))) return 'phone';
  return (await found(linked.load())) ? 'linked' : 'nothing';
}
