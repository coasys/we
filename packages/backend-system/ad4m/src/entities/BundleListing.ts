/**
 * GENERATED from src/manifest/BundleListing.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, HasMany, HasManyMethods, Model, Property } from '@coasys/ad4m';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { ImageBlock } from './ImageBlock';
import { WeNode } from './WeNode';

/**
 * An app (a bundle) listed in the marketplace: the whole file, beside what a card shows of it.
 *
 * A listing only, never an install: installing reads the file out and goes through the same prompt
 * and the same writes as an app installed from a file, so a listing grants nothing a file would not.
 * Templates and themes are their own listings because a person's library keeps them as records too;
 * an installed app is kept as its pieces, so the listing is the only record of the bundle as a whole.
 */
@Model({ name: 'BundleListing', namespace: 'we://' })
export class BundleListing extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://BundleListing' })
  flag: string = '';

  @Property({ through: 'we://name' })
  name: string = '';

  @Property({ through: 'we://description' })
  description: string = '';

  @Property({ through: 'we://icon' })
  icon: string = '';

  @Property({ through: 'we://origin' })
  origin: string = '';

  @Property({ through: 'we://slug' })
  slug: string = '';

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 1;

  /** The bundle's own id: what an install is recognised by, and an update matched with. */
  @Property({ through: 'we://bundle_id' })
  bundleId: string = '';

  /**
   * What the bundle brings, for a shelf to list it under: `''` for an app, or the one thing kept from
   * a space — `recordType`, `workflow` or `policy` — when it brings only that.
   */
  @Property({ through: 'we://bundle_kind' })
  kind: string = '';

  /** The bundle file, as JSON — what `readBundle` reads when it is installed. */
  @Property({ through: 'we://bundle_file', resolveLanguage: FILE_STORAGE_LANGUAGE })
  bundle: string | null = null;

  @HasMany(() => ImageBlock, { through: 'we://screenshot' })
  screenshots: string[] = [];
}

export interface BundleListing extends HasManyMethods<'screenshots'> {}
