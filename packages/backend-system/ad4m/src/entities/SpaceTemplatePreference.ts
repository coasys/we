/**
 * GENERATED from src/manifest/SpaceTemplatePreference.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

@Model({ name: 'SpaceTemplatePreference', namespace: 'we://' })
export class SpaceTemplatePreference extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://SpaceTemplatePreference' })
  flag: string = '';

  @Property({ through: 'we://space_url' })
  spaceUrl: string = '';

  @Property({ through: 'we://preference' })
  preference: string = '';
}
