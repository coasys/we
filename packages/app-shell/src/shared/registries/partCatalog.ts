/**
 * The parts the modules here publish, as one list: what the editor's parts palette offers and what
 * the library's Parts shelf shows.
 *
 * One list rather than two readings of `moduleRegistry.parts()`, because the two places drifted: the
 * palette offered every module's parts while the library showed only the examples', so a part a
 * module published could be placed but never found. Both read this.
 *
 * Each entry carries its part opened (`openPart`, every level): the module's own node with its
 * nested parts inlined and no frames. That is what a card draws, so a part is drawn the way it would
 * be placed, with whatever sample it carries, in a library that is in no space, where a framed
 * `$part` would draw "turn on Charts" instead of the chart.
 */
import { partWithSamples } from '@we/agent-tools';
import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { openPart } from './moduleParts';
import { moduleRegistry, type RegisteredPart } from './moduleRegistry';

export interface CatalogPart {
  /** `<moduleId>.<name>`: what a `$part` names. */
  id: string;
  name: string;
  description: string;
  /** The module that publishes it, which a space needs on to draw it. */
  module: { id: string; name: string; icon: string };
  /** A button, meter or status rather than something drawn from records: listed after the rest. */
  control: boolean;
  /** Names a placement binds, and what each is. */
  inputs: Array<{ name: string; description: string }>;
  /** The part opened, to draw on a card. Null when it cannot be opened. */
  schema: SchemaNode | null;
  /** The same, with the part's own example standing in for what it is given and reads (`ModulePart.example`). */
  picture: SchemaNode | null;
}

/**
 * `node` with an example's rows for its queries, and its inputs bound around it. Bound as a list of
 * one: `$single` takes a query or an expression, and draws nothing for a record written out.
 */
function withExample(node: SchemaNode | null, example: RegisteredPart['example']): SchemaNode | null {
  if (!node || !example) return node;
  const drawn = partWithSamples({ ...node, meta: { sample: example.rows ?? {} } } as unknown as TemplateSchema);
  return Object.entries(example.inputs ?? {}).reduce<SchemaNode>(
    (inner, [as, item]) => ({ type: '$each', props: { items: [item] as SchemaProp, as }, children: [inner] }),
    drawn,
  );
}

const humanise = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

let cached: { key: string; parts: CatalogPart[] } | undefined;

/**
 * Every published part, by module name then label. Modules register at boot, so the list is worked
 * out once per set of modules rather than on every read.
 */
export function catalogParts(): CatalogPart[] {
  const registered = moduleRegistry.parts();
  const key = Object.keys(registered).sort().join('|');
  if (cached?.key === key) return cached.parts;
  const parts = Object.values(registered)
    .filter((part) => !part.unlisted)
    .map((part): CatalogPart => {
      const schema = openPart({ type: '$part', props: { id: part.id } }, 'all');
      return {
        id: part.id,
        name: part.label ?? humanise(part.name),
        description: part.description ?? '',
        module: { id: part.moduleId, name: part.moduleName, icon: part.moduleIcon ?? 'puzzle-piece' },
        control: part.control ?? false,
        inputs: Object.entries(part.inputs ?? {}).map(([name, input]) => ({
          name,
          description: input.description ?? '',
        })),
        schema,
        picture: withExample(schema, part.example),
      };
    })
    .sort((a, b) => a.module.name.localeCompare(b.module.name) || a.name.localeCompare(b.name));
  cached = { key, parts };
  return parts;
}
