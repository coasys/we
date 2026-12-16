/**
 * Watching what a perspective holds of its schemas and workflows, for the readers that read them once
 * at open.
 *
 * A model or a workflow another member installs reaches this executor as links — the SHACL a class
 * compiles to and the annotations WE writes beside it (`shapeCodec.ts`), or a flow's states and its
 * entry in the register of flows (`workflowPort.ts`). The executor drops its own shape cache when such
 * links sync in, so a *read* made afterwards sees them; what was missing is anything that says "read
 * again". This is that: one live question per predicate an installation, an edit or a removal writes,
 * answering when its rows change.
 *
 * One question per predicate, each a single triple pattern, as the workflows' watch asks
 * (`workflowPort.ts`): a pattern the executor surely answers live, and the executor shares one
 * subscription between identical questions. The first answer of each is the rows as they are, not a
 * change, and is skipped.
 */
import type { PerspectiveProxy } from '@coasys/ad4m';
import { REC } from '@we/backend-shared';

import { RDF_TYPE, SH_NODE_SHAPE, SH_PROPERTY } from './iris';
import { ANNOTATION } from './shapeCodec';

const SH = 'http://www.w3.org/ns/shacl#';

/**
 * The predicates whose rows change when a model is registered, edited or removed: its structure
 * (the shape's fields and what each says), the constructor that makes it creatable, and the
 * annotations that say it is a model WE listed, at which version.
 */
export const WATCHED_SCHEMA_PREDICATES: readonly string[] = [
  SH_PROPERTY,
  `${SH}path`,
  `${SH}datatype`,
  `${SH}minCount`,
  `${SH}maxCount`,
  `${SH}nodeKind`,
  'ad4m://constructor',
  ANNOTATION.shapeId,
  ANNOTATION.version,
  REC.annotations,
];

const SCHEMA_QUESTIONS: readonly string[] = [
  `SELECT ?s WHERE { ?s <${RDF_TYPE}> <${SH_NODE_SHAPE}> }`,
  ...WATCHED_SCHEMA_PREDICATES.map(predicateQuestion),
];

/** The rows of one predicate: all its links, as a question the executor keeps answering. */
export function predicateQuestion(predicate: string): string {
  return `SELECT ?s ?o WHERE { ?s <${predicate}> ?o }`;
}

/**
 * Call `onChange` whenever the rows of any of `questions` change. Resolves with the stop function
 * once every question is open; if one cannot open, the ones that did are let go and this rejects.
 */
export async function watchQuestions(
  perspective: PerspectiveProxy,
  questions: readonly string[],
  onChange: () => void,
): Promise<() => void> {
  let stopped = false;
  const opened: { dispose(): void }[] = [];
  const release = () => {
    for (const live of opened.splice(0)) {
      try {
        live.dispose();
      } catch (error) {
        console.warn('ad4m: could not release a watch', error);
      }
    }
  };
  try {
    await Promise.all(
      questions.map((question) => {
        const live = perspective.liveSparql(question);
        opened.push(live);
        live.subscribe((snapshot) => {
          // The first answer is what the perspective holds now; a failed open is no change either.
          if (!stopped && snapshot.status === 'ready' && !snapshot.initial) onChange();
        });
        return live.first;
      }),
    );
  } catch (error) {
    stopped = true;
    release();
    throw error;
  }
  return () => {
    stopped = true;
    release();
  };
}

/** Call `onChange` whenever the perspective's schemas change. */
export const watchSchemaLinks = (perspective: PerspectiveProxy, onChange: () => void): Promise<() => void> =>
  watchQuestions(perspective, SCHEMA_QUESTIONS, onChange);
