/**
 * Reading a space's schemas and workflows again when they change, for the stores that read them at
 * open.
 *
 * A model, a section or a workflow installed by another member reaches a space that is already open
 * as links, and a read made at open does not see them. The backend's ports announce such a change
 * (`SchemaPort.watchSchemas`, `WorkflowPort.watchDefinitions`); this turns the announcements into
 * reads, with the three guarantees a store needs: reads never overlap (a change that lands during one
 * is read once more after it, however many arrive), nothing is read once the watch is stopped, and
 * stopping while the watch is still opening ends it as soon as it has.
 *
 * A backend without the announcement has one writer, and what this agent writes it reads for itself:
 * the watch is then nothing, and stopping it is a no-op.
 */
import type { DatasetHandle, SchemaPort, WorkflowPort } from '@we/backend-shared';

export interface SchemaWatchOptions {
  /** Who watches, for the warning: `ShapeStore`. */
  store: string;
  /** What is read again, for the warning: `the space’s models`. */
  what: string;
  /** Read again. Never run twice at once. */
  reload: () => Promise<void>;
}

/** Start watching what `open` announces. Returns the stop function; call it when the space or the backend changes. */
export function watchChanges(
  open: ((onChange: () => void) => Promise<() => void>) | undefined,
  { store, what, reload }: SchemaWatchOptions,
): () => void {
  if (!open) return () => {};
  let live = true;
  let running = false;
  let again = false;
  let stop: (() => void) | undefined;

  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        try {
          await reload();
        } catch (error) {
          if (live) console.warn(`${store}: could not read ${what} again`, error);
        }
      } while (again && live);
    } finally {
      running = false;
    }
  };

  open(() => {
    if (live) void run();
  }).then(
    (stopWatching) => {
      if (!live) {
        stopWatching();
        return;
      }
      stop = stopWatching;
      // The watch hears what changes from now on; what changed between the store's read and here it
      // does not, so read once more, through the same serialized path.
      void run();
    },
    (error: unknown) => {
      if (live) console.warn(`${store}: could not watch ${what}`, error);
    },
  );

  return () => {
    live = false;
    stop?.();
    stop = undefined;
  };
}

/** Watch the schemas a dataset holds: its models and the classes its other apps brought. */
export function watchSchemas(
  schemas: Pick<SchemaPort, 'watchSchemas'> | undefined,
  dataset: DatasetHandle,
  options: SchemaWatchOptions,
): () => void {
  return watchChanges(schemas?.watchSchemas && ((onChange) => schemas.watchSchemas!(dataset, onChange)), options);
}

/** Watch which workflows a dataset holds, and what each defines. */
export function watchWorkflowDefinitions(
  workflows: Pick<WorkflowPort, 'watchDefinitions'> | null | undefined,
  dataset: DatasetHandle,
  options: SchemaWatchOptions,
): () => void {
  return watchChanges(
    workflows?.watchDefinitions && ((onChange) => workflows.watchDefinitions!(dataset, onChange)),
    options,
  );
}
