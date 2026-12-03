/** Types only: `typecheck` reads this, and nothing runs it. */
import { within } from './waits.mjs';

declare const nested: PromiseLike<Promise<string>>;

/** What `within` waits on is flattened, as the promise it returns flattens it. */
export const flattened: () => Promise<string> = () => within(nested, 1);
