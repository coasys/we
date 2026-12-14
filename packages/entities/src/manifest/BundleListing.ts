import type { CoreEntityDef } from './defs';

/**
 * An app (a bundle) listed in the marketplace: the whole file, beside what a card shows of it.
 *
 * A listing only, never an install: installing reads the file out and goes through the same prompt
 * and the same writes as an app installed from a file, so a listing grants nothing a file would not.
 * Templates and themes are their own listings because a person's library keeps them as records too;
 * an installed app is kept as its pieces, so the listing is the only record of the bundle as a whole.
 */
export const BundleListing: CoreEntityDef = {
  base: 'WeNode',
  methodRelations: ['screenshots'],
  entity: {
    flag: { predicate: 'we://flag', value: 'we://bundle_listing' },
    properties: {
      name: { type: 'string', predicate: 'we://name', default: '' },
      description: { type: 'string', predicate: 'we://description', default: '' },
      icon: { type: 'string', predicate: 'we://icon', default: '' },
      origin: { type: 'string', predicate: 'we://origin', default: '' },
      slug: { type: 'string', predicate: 'we://slug', default: '' },
      version: { type: 'number', predicate: 'we://version', default: 1 },
      /** The bundle's own id: what an install is recognised by, and an update matched with. */
      bundleId: { type: 'string', predicate: 'we://bundle_id', default: '' },
      /**
       * What the bundle brings, for a shelf to list it under: `''` for an app, or the one thing kept from
       * a space — `recordType`, `workflow` or `policy` — when it brings only that.
       */
      kind: { type: 'string', predicate: 'we://bundle_kind', default: '' },
      /** The bundle file, as JSON — what `readBundle` reads when it is installed. */
      bundle: { type: 'string', predicate: 'we://bundle_file', format: 'file', default: null },
    },
    relations: {
      screenshots: { target: 'ImageBlock', cardinality: 'many', predicate: 'we://screenshot' },
    },
  },
};
