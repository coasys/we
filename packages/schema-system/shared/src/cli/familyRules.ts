/**
 * What `audit:families` reports in one source file: a raw scale step on a spacing or corner prop
 * where a family names the same value, so the step could say what it is for instead of how big it
 * is. See family-audit.ts for the rule and the ratchet.
 *
 * "Fits" is an exact match with a family's default: `gap: '300'` is what `stack` resolves to when no
 * theme speaks, so writing `stack` (or `inline`, or whichever names the job) changes nothing today
 * and lets a theme move it tomorrow. A step no family matches (`gap: '250'`) is a legitimate step
 * and not reported. Which family is right is the job, which only the author knows: the finding
 * lists every family with that value, and the author picks one, or pins the step.
 */
import { type FamilyAxis, semanticValues } from '@we/tokens';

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

export interface FamilyStep {
  /** 1-based. */
  line: number;
  prop: string;
  step: string;
  families: string[];
  /** The reason in a `/* pinned: reason *\/` written just before the prop, if there is one. */
  pinned?: string;
}

/** A prop written with a quoted step, in TS or JSON: `gap: '300'`, `"p": "500"`. */
const STEP_PROP = /(?<![\w$.-])(['"]?)([a-z]+)\1\s*:\s*(['"])(\d+)\3/g;
/** The marker, as the last thing before the prop: on its line or alone on the line above. */
const PIN = /\/\*\s*pinned:\s*([^*]*?)\s*\*\/\s*$/;

/**
 * Every step in a source file that a family fits, with its pin if it has one.
 *
 * Source rather than the composed tree, unlike `audit:literals`: the question is about a site, the
 * line an author writes and the place a pin goes, and a fragment mapped over a list is one site
 * however many nodes it draws.
 */
export function familySteps(source: string): FamilyStep[] {
  const out: FamilyStep[] = [];
  for (const match of source.matchAll(STEP_PROP)) {
    const [, , prop, , step] = match;
    const families = familiesAt(prop, step);
    if (families.length === 0) continue;
    const index = match.index;
    const lineStart = source.lastIndexOf('\n', index - 1) + 1;
    const before = source.slice(source.lastIndexOf('\n', lineStart - 2) + 1, index);
    const pin = PIN.exec(before);
    const line = source.slice(0, index).split('\n').length;
    out.push({ line, prop, step, families, ...(pin ? { pinned: pin[1] } : {}) });
  }
  return out;
}
