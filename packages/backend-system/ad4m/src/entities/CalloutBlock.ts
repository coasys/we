/**
 * GENERATED from src/manifest/CalloutBlock.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

@Model({ name: 'CalloutBlock', namespace: 'we://' })
export class CalloutBlock extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://CalloutBlock' })
  flag: string = '';

  @Property({ through: 'we://text' })
  text: string = '';

  /** Which kind of callout — the colour and default glyph `CalloutDisplay` draws. */
  @Property({
    through: 'we://variant',
    options: [{ value: 'info' }, { value: 'warning' }, { value: 'error' }, { value: 'success' }],
  })
  variant: string = 'info';

  /** A glyph of its own, instead of the variant's. */
  @Property({ through: 'we://icon' })
  icon: string = '';

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 0;
}
