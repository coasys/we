/**
 * Which spacing or corner family a raw step could be: the families whose default is that step, on
 * every axis the prop sets. Read by `audit:families` over source and by the agent tools over the
 * tree an edit made, so both name the same families for the same step.
 */
import { type FamilyAxis, semanticValues } from '@we/tokens';

import { childrenOf } from './treeUtils';
import type { SchemaNode } from './types';

/** The props a family can stand on, and the family axes each one sets. */
const PROP_AXES: Record<string, FamilyAxis[]> = {
  gap: ['gap'],
  p: ['paddingX', 'paddingY'],
  px: ['paddingX'],
  pl: ['paddingX'],
  pr: ['paddingX'],
  py: ['paddingY'],
  pt: ['paddingY'],
  pb: ['paddingY'],
  ...Object.fromEntries(
    ['r', 'rt', 'rb', 'rl', 'rr', 'rtl', 'rtr', 'rbl', 'rbr'].map((prop): [string, FamilyAxis[]] => [prop, ['radius']]),
  ),
};

/** `var(--theme-var, var(--we-space-300))` → `300`: the step a family resolves to with no theme. */
function defaultStep(chain: string): number | null {
  const step = /var\(--we-(?:space|radius)-(\d+)\)\)$/.exec(chain);
  return step ? Number(step[1]) : null;
}

/** `{ axis: { step: [families] } }`, from the family table, so a new family is audited the day it lands. */
const BY_STEP = Object.fromEntries(
  (['gap', 'paddingX', 'paddingY', 'radius'] as FamilyAxis[]).map((axis) => {
    const at: Record<number, string[]> = {};
    for (const [name, chain] of Object.entries(semanticValues(axis))) {
      const step = defaultStep(chain);
      if (step !== null) (at[step] ??= []).push(name);
    }
    return [axis, at];
  }),
) as Record<FamilyAxis, Record<number, string[]>>;

/**
 * The families a prop could name in place of a step: those offering every axis the prop sets, at
 * that step on each. `p: '500'` is `surface`; `p: '300'` is nothing, since `item` is 300 across and
 * 200 down.
 */
export function familiesAt(prop: string, step: string): string[] {
  const axes = PROP_AXES[prop];
  if (!axes || !/^\d+$/.test(step)) return [];
  const n = Number(step);
  const [first, ...rest] = axes.map((axis) => BY_STEP[axis][n] ?? []);
  return first.filter((name) => rest.every((names) => names.includes(name)));
}

export interface FamilyFit {
  /** The node's id, when it has one. */
  id?: string;
  prop: string;
  step: string;
  families: string[];
}

/** Every step on a node's own props in a tree that a family fits, each node once. */
export function familyFits(root: SchemaNode): FamilyFit[] {
  const out: FamilyFit[] = [];
  const seen = new Set<SchemaNode>();
  const walk = (node: SchemaNode) => {
    if (seen.has(node)) return;
    seen.add(node);
    for (const [prop, value] of Object.entries(node.props ?? {})) {
      if (typeof value !== 'string') continue;
      const families = familiesAt(prop, value);
      if (families.length > 0)
        out.push({ ...(typeof node.id === 'string' ? { id: node.id } : {}), prop, step: value, families });
    }
    for (const child of childrenOf(node)) walk(child);
  };
  walk(root);
  return out;
}

const fitKey = (f: FamilyFit) => `${f.id ?? ''}|${f.prop}|${f.step}`;

/**
 * A sentence for an author who just wrote steps a family fits, or undefined when they wrote none.
 *
 * Only what is new against `before`: an edit answers for its own steps, not the template's history.
 * Advice, never a refusal: a step is valid, and some steps are steps on purpose.
 */
export function familyHint(after: SchemaNode, before?: SchemaNode): string | undefined {
  const had = new Set((before ? familyFits(before) : []).map(fitKey));
  const fresh = familyFits(after).filter((f) => !had.has(fitKey(f)));
  if (fresh.length === 0) return undefined;
  const shown = fresh
    .slice(0, 3)
    .map(
      (f) => `${f.prop}: '${f.step}'${f.id ? ` on ${f.id}` : ''} is ${f.families.map((n) => `'${n}'`).join(' or ')}`,
    );
  const more = fresh.length > 3 ? `, and ${fresh.length - 3} more` : '';
  return (
    `${fresh.length === 1 ? 'A step' : `${fresh.length} steps`} you wrote ${fresh.length === 1 ? 'has' : 'have'} a name ` +
    `that says the job, which lets a theme tune it: ${shown.join('; ')}${more}. Use the name that fits ` +
    'what the space is for; keep the step only where it must not move with the theme.'
  );
}
