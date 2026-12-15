/**
 * Refusing an executor whose store is older than the one this build writes for.
 *
 * ## What goes wrong without it
 *
 * Opening a space registers WE's core shapes in it (`refreshSpaceSdna`), and an executor replaces the
 * stored links of any that differ. Since ad4m#2166 shapes are stated in the W3C's IRIs, so against an
 * executor from before it every core shape differs: just opening a shared space would rewrite its
 * shapes, for everybody in it, in a form the WE builds made for that executor do not read.
 *
 * The version an executor reports cannot say which it is. ad4m#2166 changed the store within one
 * version number, and the RPC methods did not change with it.
 *
 * ## How it is told
 *
 * The same change declared `rdf:`, `sh:` and the other prefixes in every SPARQL query. A query that
 * uses one without declaring it is answered after the change and fails to parse before it. It reads
 * nothing that matters and writes nothing, and asks about the store's terms rather than about a build.
 *
 * It needs a perspective to ask in. With none there is no space to harm, and the first one made is
 * asked before anything is written to it.
 */
import type { PerspectiveProxy } from '@coasys/ad4m';
import { BackendUnsupportedError } from '@we/backend-shared';

/** Answered only where the executor declares the prefixes itself. */
const PROBE = 'SELECT ?shape WHERE { ?shape rdf:type sh:NodeShape } LIMIT 1';

/** What an executor from before the change answers the probe with. */
const UNKNOWN_PREFIX = /prefix not found/i;

/** The executor keeps spaces in an older form than this build writes, so none is opened. */
export class OlderStoreError extends BackendUnsupportedError {
  constructor() {
    super(
      'This server runs an older AD4M than this version of WE is made for. Opening a space from here would change ' +
        'it for everyone who uses it with the older version, so WE has not opened any. Use the version of WE made ' +
        'for this server.',
    );
  }
}

type Queryable = Pick<PerspectiveProxy, 'querySparql'>;

/**
 * Says whether an executor's store is the form this build writes, asked once per connection.
 *
 * The first perspective that gives a plain answer decides for all, since they share one executor. One
 * that fails for another reason (its own store would not open) says nothing either way, so the next is
 * asked. Where none can say, it is asked again next time and nothing is refused.
 */
export function createStoreFormatCheck(): (perspectives: readonly Queryable[]) => Promise<void> {
  let current = false;
  return async (perspectives) => {
    if (current) return;
    for (const perspective of perspectives) {
      try {
        await perspective.querySparql(PROBE);
        current = true;
        return;
      } catch (error) {
        if (UNKNOWN_PREFIX.test(error instanceof Error ? error.message : String(error))) throw new OlderStoreError();
      }
    }
  };
}
