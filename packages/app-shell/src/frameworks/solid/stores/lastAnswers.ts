/**
 * The rows the renderer keeps of what each view last showed, told when they stop being anybody's.
 *
 * The Solid renderer keeps them (`clearLastAnswers` in `@we/schema-solid`) so going back to a space
 * draws its last rows at once while its queries re-ask. The stores do not reach the renderer, so the
 * Solid host tells it: a dataset that is gone takes its rows with it, and signing out takes them all,
 * since the next agent to sign in must not be shown the last one's.
 */
import type { DatasetStore } from '@shared/stores/DatasetStore';
import type { SessionStore } from '@shared/stores/SessionStore';
import { clearLastAnswers, clearLastAnswersFor } from '@we/schema-solid';
import { createEffect, onCleanup } from 'solid-js';

export function followLastAnswers(stores: {
  datasetStore: Pick<DatasetStore, 'onDatasetRemoved'>;
  sessionStore: Pick<SessionStore, 'bootState'>;
}): void {
  onCleanup(stores.datasetStore.onDatasetRemoved(clearLastAnswersFor));
  createEffect(() => {
    if (stores.sessionStore.bootState() === 'login') clearLastAnswers();
  });
}
