/**
 * GENERATED from src/manifest/CodeBlock.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Flag, Model, Property } from '@coasys/ad4m';

import { WeNode } from './WeNode';

@Model({ name: 'CodeBlock', namespace: 'we://' })
export class CodeBlock extends WeNode {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://CodeBlock' })
  flag: string = '';

  @Property({ through: 'we://code', required: true })
  code: string = '';

  @Property({ through: 'we://language' })
  language: string = '';

  @Property({ through: 'we://title' })
  title: string = '';

  @Property({ through: 'we://version', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 0;
}
