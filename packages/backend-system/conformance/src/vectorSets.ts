/**
 * What every file of a vector set says about itself: the schema beside it it is valid against, its
 * family and the set's version, the spec version it pins, and how an answer is compared with what it
 * expects. The recorders write it at the top of each file; `docs/spec/README.md` ("Vector sets") says
 * what each member means, and `runners/compare.mjs` applies `compare`.
 */

/** How an answer is compared: JSON Pointers left out, and lists compared as sets (`*` is any key or index). */
export interface CompareRule {
  ignore: string[];
  unordered: string[];
}

export interface VectorSetHeader {
  $schema: string;
  family: string;
  version: string;
  spec: { name: string; version: string };
  about: string;
  compare: CompareRule;
}

/**
 * The operations vector set's version, in every file of the set. Major: a file's shape, or an answer
 * a case expects, changed; minor: cases added; patch: wording. Say what changed in
 * `vectors/operations/CHANGELOG.md`.
 */
export const OPERATIONS_VECTORS_VERSION = '1.1.0';

/** The operations spec version the set pins (`docs/spec/operations/README.md`). */
const OPERATIONS_SPEC = { name: 'operations', version: '1.4' };

/** The header of one operations vector file, its schema named relative to the file. */
export function operationsHeader(
  schema: string,
  about: string,
  compare: CompareRule = { ignore: [], unordered: [] },
): VectorSetHeader {
  return {
    $schema: schema,
    family: 'operations',
    version: OPERATIONS_VECTORS_VERSION,
    spec: OPERATIONS_SPEC,
    about,
    compare,
  };
}
