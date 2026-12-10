/**
 * A read made once, with this agent's predictions laid over it as over a live read.
 *
 * Some reads are not worth following — a record in a dataset nobody has on screen, which changes
 * rarely and whose subscription would be paid for every change — but must still show what this agent
 * has just done to it. A one-shot `findAll` draws a prediction only while its run is going; once the
 * run has returned it reads the committed rows, and a read made before then would go on showing the
 * old answer. This is the same read as a live query that reads again only when its holder says the
 * rows may have changed (`trigger`), so the predictions are drawn and retired by the one mechanism
 * every live read uses (`withPredictedPages`): drawn at once, and once the run has landed, retired by
 * the next read that carries the write — the read the holder triggers when it does.
 */
import { type EntityClass as BackendEntityClass } from '@we/backend-shared';
import { createLiveQuery, type LivePage, type LiveQuery, type QueryOptions } from '@we/query';

import { getEntity } from './entityRegistry';
import { withPredictedPages } from './predictions/live';
import { readShapeOf } from './predictions/overlay';
import { boundPredictions } from './predictions/registry';

/**
 * `entity`'s records in `dataset` as `options` ask for them, read on opening and again each time
 * `trigger` calls back, with the predictions bound to the entity stand-ins (`bindPredictions`) laid
 * over every page. `trigger` is subscribed to as the handle opens; what it returns stops it.
 *
 * Read from the class the backend registered, as the stand-ins' own reads are — the class's rows,
 * named and adapted as a store's live read of the same question names them, so a part read once and
 * the same part followed show the same rows.
 */
export function predictedOnce<T = unknown>(
  entity: string,
  dataset: unknown,
  options: QueryOptions,
  trigger: (onChange: () => void) => () => void,
): LiveQuery<LivePage<T>> {
  const live = createLiveQuery<LivePage<T>>({
    // Looked up at each read, as a stand-in's are: the backend registered now is the one asked.
    read: async () => {
      const cls = getEntity(entity, dataset) as unknown as BackendEntityClass<T>;
      return { results: await cls.findAll(dataset, options) };
    },
    watch: trigger,
  });
  const predictions = boundPredictions();
  if (!predictions) return live;
  return withPredictedPages(predictions, live, dataset, readShapeOf([entity], options), options);
}
