/**
 * GENERATED from src/manifest/ImageBlock.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { fileToDataUri, Flag, Model, Property } from '@coasys/ad4m';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { WeNode } from './WeNode';

@Model({ name: 'ImageBlock', namespace: 'we://' })
export class ImageBlock extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://ImageBlock' })
  flag: string = '';

  @Property({ through: 'we://src', required: true, resolveLanguage: FILE_STORAGE_LANGUAGE, transform: fileToDataUri })
  src: string = '';

  @Property({ through: 'we://altText' })
  altText: string = '';

  @Property({ through: 'we://width', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  width: number = 0;

  @Property({ through: 'we://height', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  height: number = 0;

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 0;
}
