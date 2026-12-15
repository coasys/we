/** A vector file's comparison rule: JSON Pointers, `*` standing for any key or index. */
export interface CompareRule {
  ignore?: readonly string[];
  unordered?: readonly string[];
}

export function canonicalJson(value: unknown): string;
export function byCodePoint(a: string, b: string): number;
export function normalise(value: unknown, rule?: CompareRule): unknown;
export function difference(expected: unknown, actual: unknown, rule?: CompareRule): string | null;
export function matches(expected: unknown, actual: unknown, rule?: CompareRule): boolean;
