/**
 * GENERATED from src/manifest/AudioBlock.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { fileToDataUri, Flag, Model, Property } from '@coasys/ad4m';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { WeNode } from './WeNode';

@Model({ name: 'AudioBlock', namespace: 'we://' })
export class AudioBlock extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://AudioBlock' })
  flag: string = '';

  @Property({ through: 'we://title', required: true })
  title: string = '';

  @Property({ through: 'we://artist' })
  artist: string = '';

  @Property({
    through: 'we://audio_url',
    required: true,
    resolveLanguage: FILE_STORAGE_LANGUAGE,
    transform: fileToDataUri,
  })
  audioUrl: string = '';

  @Property({ through: 'we://duration', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  duration: number = 0;

  @Property({ through: 'we://album_art' })
  albumArt: string = '';

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 0;
}
