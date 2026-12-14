/**
 * The pieces of Arkhive worth taking on their own, each published as a part (`meta.role: 'part'`)
 * with the records it reads and a few rows to be drawn against before anything is installed.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { circumpunct } from './marks.ts';

const part = (
  id: string,
  name: string,
  description: string,
  kinds: string[],
  sample: Record<string, unknown>,
  node: SchemaNode,
): TemplateSchema & { id: string } =>
  ({
    schemaVersion: 2,
    id: `arkhive-${id}`,
    meta: { name, description, icon: 'puzzle-piece', role: 'part', kinds, sample },
    ...node,
  }) as TemplateSchema & { id: string };

export const arkhiveParts: Array<TemplateSchema & { id: string }> = [
  part(
    'zome-sign',
    'Circumpunct',
    'A ring with a dot at its centre, drawn in the theme’s ink at any size: the sign for putting something in',
    [],
    {},
    { type: 'Column', props: { width: '96px' }, children: [circumpunct()] },
  ),
];
