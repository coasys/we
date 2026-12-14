/**
 * GENERATED from src/manifest/VideoBlock.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/entities generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

@Model({ name: 'VideoBlock' })
export class VideoBlock extends WeNode {
  @Flag({ through: 'we://flag', value: 'we://video_block' })
  flag: string = '';

  @Property({ through: 'we://title' })
  title: string = '';

  @Property({ through: 'we://url', required: true })
  url: string = '';

  @Property({ through: 'we://duration', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  duration: number = 0;

  @Property({ through: 'we://thumbnail' })
  thumbnail: string = '';

  @Property({ through: 'we://provider' })
  provider: string = '';

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 0;
}
