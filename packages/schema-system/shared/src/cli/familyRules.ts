/**
 * What `audit:families` reports in one source file: a raw scale step on a spacing or corner prop
 * where a family names the same value, so the step could say what it is for instead of how big it
 * is. See family-audit.ts for the rule and the ratchet.
 *
 * "Fits" is an exact match with a family's default: `gap: '300'` is what `peers` resolves to when no
 * theme speaks, so writing `peers` (or `related`, or whichever names the job) changes nothing today
 * and lets a theme move it tomorrow. A step no family matches (`gap: '250'`) is a legitimate step
 * and not reported. Which family is right is the job, which only the author knows: the finding
 * lists every family with that value, and the author picks one, or pins the step.
 */
import { familiesAt } from '../familyFit';

export { familiesAt };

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
