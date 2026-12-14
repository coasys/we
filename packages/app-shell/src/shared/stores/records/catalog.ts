/**
 * The record store's catalog: every kind of record the space on screen knows of, and how each is drawn,
 * made and named — what templates read as the `entities` contract. Part of `RecordStore` — see
 * `../RecordStore.ts`.
 *
 * Worked out by the record catalog kernel (`kernels/recordCatalog.ts`, with its vectors) from the
 * declarations: WE's own models, the modules', the space's own models, its key's layer over how each is
 * laid out, the classes the dataset holds, and the community's vocabularies. Recomputed when any of
 * them changes, so a model defined a moment ago has a form and a display a moment later, and a state a
 * community names is offered by every field drawing from its vocabulary.
 *
 * **How fresh.** The space's own models are read on entering the space, not followed: on some backends
 * they are installed schema rather than records, with nothing to follow. So a model somebody else
 * defines reaches these lists at the latest when the space is next on screen, and the contract's
 * members say `peers: on-visit`.
 */
import type { EntitySchema } from '@we/backend-shared';
import { getRegisteredEntityNames } from '@we/entities';
import type { Accessor } from '@we/reactivity';

import {
  type CreatableEntity,
  type DeclaredClass,
  type DisplayableKind,
  interpretationCandidatesOf,
  recordCatalog,
  vocabulariesNamed,
} from '../../kernels/recordCatalog';
import { moduleRegistry } from '../../registries/moduleRegistry';
import { CORE_HINT_ENTITIES } from '../../shapes/hintEditor';
import type { TypePresentation } from '../../shapes/presentation';
import type { RecordDisplay } from '../../shapes/recordDisplay';
import { CORE_CATALOG } from '../../shapes/spaceShapes';
import { stableList } from '../../stableList';
import type { RecordStore } from '../RecordStore';
import type { ShapeStore } from '../ShapeStore';
import type { RecordContext } from './context';

export interface RecordCatalogDeps extends Pick<RecordContext, 'reactivity' | 'datasetStore'> {
  /** The space's own models, and whether they have answered. */
  shapeStore: Pick<ShapeStore, 'spaceDefined' | 'shapesLoaded'>;
  /** The space's layer of each type's presentation, by type — its key, read by the kinds part. */
  typeStyles: Accessor<Record<string, TypePresentation>>;
  /** The community's own list for a vocabulary, where it has one — lent by the space store. */
  vocabulary: Accessor<((vocabulary: string) => string[] | undefined) | undefined>;
}

/** One of the community's own models as the space keeps it, whether or not it could be adopted. */
export interface SpaceModel {
  /** Its own record — what the host's model dialogs name it by. */
  id: string;
  name: string;
  icon: string;
  description: string;
  version: number;
  /** Why it could not be adopted; empty for a healthy one. */
  problems: string[];
}

export type RecordCatalogPart = Pick<
  RecordStore,
  'displays' | 'kinds' | 'creatable' | 'declared' | 'spaceDefined' | 'hintable' | 'interpretable' | 'entitiesLoaded'
>;

export function createRecordCatalog(deps: RecordCatalogDeps): RecordCatalogPart {
  const { reactivity, datasetStore, shapeStore, typeStyles, vocabulary } = deps;

  /** The community's own list for each vocabulary a model here draws from, where it has one. */
  function vocabularyLists(): Record<string, string[]> {
    const lend = vocabulary();
    const out: Record<string, string[]> = {};
    if (!lend) return out;
    for (const name of vocabulariesNamed(CORE_CATALOG, shapeStore.spaceDefined())) {
      const list = lend(name);
      if (list) out[name] = list;
    }
    return out;
  }

  /** What the registered modules declare — read when the catalog is, as the class registry is. */
  function moduleEntities(): Record<string, EntitySchema> {
    return Object.assign(
      {},
      ...moduleRegistry.all().map(({ definition }) => definition.contributes?.entities?.manifest.entities ?? {}),
    ) as Record<string, EntitySchema>;
  }

  const catalog = reactivity.memo(() =>
    recordCatalog({
      core: CORE_CATALOG,
      modules: moduleEntities(),
      shapes: shapeStore.spaceDefined(),
      typeStyles: typeStyles(),
      declared: datasetStore.currentDatasetEntities(),
      vocabularies: vocabularyLists(),
      registered: getRegisteredEntityNames(),
    }),
  );

  /*
    A class the space holds under a name WE already has is not offered for extraction: every reader
    resolves the name to WE's class, which a pass would then write into. Said once per change, so the
    space's own class going unoffered is not silent.
  */
  reactivity.effect(() => {
    const { shadowed } = interpretationCandidatesOf(
      CORE_CATALOG,
      shapeStore.spaceDefined(),
      datasetStore.currentDatasetEntities(),
      getRegisteredEntityNames(),
    );
    if (shadowed.length)
      console.warn(
        `extraction: not offering ${shadowed.map((n) => `"${n}"`).join(', ')} from this space's own classes — ` +
          `WE has a class of the same name, which the name would extract into instead`,
      );
  });

  // A row whose fields have not changed keeps its object, so a list a template draws keeps its rows.
  const sameRow = <T extends object>(a: T, b: T) => {
    const keys = Object.keys(a) as (keyof T)[];
    return (
      keys.length === Object.keys(b).length && keys.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
    );
  };
  const creatable = stableList<CreatableEntity>(
    reactivity,
    () => catalog().creatable,
    (row) => row.value,
    sameRow,
  );
  const kinds = stableList<DisplayableKind>(
    reactivity,
    () => catalog().kinds,
    (row) => row.value,
    sameRow,
  );
  const declared = stableList<DeclaredClass>(
    reactivity,
    () => catalog().declared,
    (row) => row.name,
    sameRow,
  );

  /*
    Beside `declared`, which lists only what a name resolves to: a model that cannot be adopted is not
    a kind of record, and is still something the community has and may need to open and mend.
  */
  const spaceDefined = stableList<SpaceModel>(
    reactivity,
    () =>
      shapeStore.spaceDefined().map(({ id, name, icon, description, version, problems }) => ({
        id,
        name,
        icon,
        description,
        version,
        problems,
      })),
    (row) => row.id,
    sameRow,
  );

  // WE's own declarations decide it, so it never changes while the app runs.
  const hinted = [...CORE_HINT_ENTITIES];
  const hintable = () => hinted;

  /*
    One display per kind that can be shown. A map rather than a lookup action because a template reads
    it in a value position — a feed indexes it by each row's type — and `$invoke` cannot return a value.
  */
  const displays = reactivity.memo<Record<string, RecordDisplay>>(() => catalog().displays);
  const interpretable = reactivity.memo<string[]>(() => catalog().interpretable);

  /*
    Whether the lists are whole. WE's own kinds are in them at once; the space's models and the classes
    it already held arrive a few round trips later. A standing watch of what a pass may write waits for
    this, because one registered from part of the list is removed and registered again when the rest
    arrives — writes to the shared graph from every member, ending where they started.
  */
  const entitiesLoaded = reactivity.memo(
    () => shapeStore.shapesLoaded() && datasetStore.currentDatasetEntitiesLoaded(),
  );

  return { displays, kinds, creatable, declared, spaceDefined, hintable, interpretable, entitiesLoaded };
}
