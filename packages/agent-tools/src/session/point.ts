/**
 * point_at — a spotlight on part of the person's screen, with a few words beside it.
 *
 * "Where do I change who can post?" is answered best by lighting up the button. The assistant names
 * what to point at, never how to find it: one of the host's own targets (the rail's buttons, each
 * with what it is), or a node of the space's template by the alias `template_read` gave it — so the
 * view it has just built can be shown the moment it exists. The host draws the spotlight over
 * everything else, and no component has to take part.
 *
 * A node is named by alias because that is all the model has seen. Aliases are numbered afresh for
 * each version of a template, so the alias is read against the template as it is stored now, the
 * same preparation `template_read` makes; an alias from an older version may name a different node,
 * which is why the description asks for a fresh read after a change.
 */
import type { RecordHost, SessionToolset } from '../core/conversation';
import { TEMPLATE_READ, templateNodeId } from '../records/template/templateToolset';

export const POINT_AT = 'point_at';

/** One part of the host's screen the assistant may point at. */
export interface PointTarget {
  /** What the model names it by — `space_settings`. */
  name: string;
  /** What it is, for the model. */
  description: string;
}

/** What to light up, as the host finds it. */
export type Pointed = { target: string } | { node: string };

export interface PointToolsetOptions {
  targets: PointTarget[];
  /** The space's own template, to point at one of its nodes. Absent: only the host's targets. */
  template?: { recordId: string; records: RecordHost };
  /** Light it up. Answers what the person now sees, in a sentence, or throws. */
  point(what: Pointed, label: string): Promise<string>;
}

export function createPointToolset(options: PointToolsetOptions): SessionToolset {
  const targets = new Map(options.targets.map((t) => [t.name, t]));
  const listed = options.targets.map((t) => `- \`${t.name}\`: ${t.description}`).join('\n');
  const nodes = options.template
    ? ` Or a part of the space's layout, by the id ${TEMPLATE_READ} gave it (\`n12\`): read the layout again after changing it, since the ids are renumbered.`
    : '';
  return {
    tools: [
      {
        name: POINT_AT,
        description:
          'Light up part of the person’s screen with a short label beside it, to show them where something is ' +
          `or what you just made. Use it rather than describing where to look. The targets:\n${listed}\n${nodes}`,
        parameters: {
          type: 'object',
          properties: {
            target: { type: 'string', description: 'One of the targets, or a layout node’s id (`n12`).' },
            label: { type: 'string', description: 'A few words shown beside it: "Your tool list", "Who can post".' },
          },
          required: ['target', 'label'],
        },
        writes: false,
      },
    ],
    async call(_name, args) {
      const target = typeof args.target === 'string' ? args.target.trim() : '';
      const label = typeof args.label === 'string' ? args.label.trim().slice(0, 80) : '';
      if (!target) return { text: 'Error: Give the `target` to point at.' };
      if (targets.has(target)) return { text: await options.point({ target }, label) };
      if (/^n\d+$/.test(target) && options.template) {
        const { recordId, records } = options.template;
        const record = await records.read('Template', recordId);
        const node = record ? templateNodeId(record, target) : undefined;
        if (!node)
          return { text: `Error: The layout has no node ${target}. Read it again with ${TEMPLATE_READ} for its ids.` };
        return { text: await options.point({ node }, label) };
      }
      return {
        text: `Error: \`target\` is one of ${[...targets.keys()].join(', ')}${options.template ? ', or a layout node’s id (`n12`)' : ''}.`,
      };
    },
  };
}
