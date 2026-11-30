/**
 * What people make in a space: the boards that arrange its work, files, and where content with no
 * other home lives. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * A post is written by the composer itself, through `core.createPost`, `core.updatePost` and
 * `core.deletePost` (see `shared/composerWrites.ts`); what is here is the boards' host writes
 * (`shared/boards.ts`), uploads, and the space's own collection as a home for content.
 */
import { compressImageToFileData, type DatasetProxy, dataURIToFileData } from '@we/entities';

import { createBoardActions } from '../../boards';
import { fileAsDataURI } from '../../fileDataURI';
import type { ModuleHostServices } from '../../registries/moduleHostServices';
import { uploadOf } from '../../uploadOf';
import type { ContentHomes } from '../RecordStore';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';
import type { SpaceNavigation } from './navigation';
import type { SpaceTaskStates } from './taskStates';

export interface SpaceContentDeps extends SpaceContext {
  navigation: { members: Pick<SpaceNavigation['members'], 'root' | 'landmarks'> };
  /** The states a person is offered — what a board the host makes is seeded from. */
  taskStates: Pick<SpaceTaskStates, 'offeredTaskStates'>;
}

export function createSpaceContent(deps: SpaceContentDeps) {
  const { toasts, sessionStore: session, datasetStore, navigation, taskStates } = deps;
  const { root: spaceRoot, landmarks: spaceLandmarks } = navigation.members;

  /**
   * The dataset a board write means: the one named, or the space on screen.
   *
   * Named rather than assumed, because a board is not always made where the reader is looking — the
   * extraction hook runs wherever the election landed. It resolves the same dataset
   * `interpretCollection` does, which is the one the pass just wrote its records into, so a board
   * cannot land somewhere its own cards did not.
   */
  function datasetFor(uri?: string): DatasetProxy | undefined {
    if (!uri) return datasetStore.currentDataset()?.handle;
    return datasetStore.datasets().find((d) => d.sharedUri === uri || d.id === uri)?.handle;
  }

  /*
    The board writes the host makes itself, from `shared/boards.ts`: a board for a container once
    extraction leaves work in it, and a column on the space's own board for a state just named. A
    template's board writes — opening the space's board, adding a task, moving and arranging cards,
    removing a column — are its own operations and task moves.
  */
  const boards = createBoardActions({
    operations: deps.operations,
    dataset: datasetFor,
    invoker: () => session.me()?.did,
    offeredStates: () => taskStates.offeredTaskStates(),
  });

  /*
    Extraction's hook for a board — see the declaration on `ModuleHostServices`, and `ensureBoardFor`
    for why it only fires once the collection holds a task. Lent from here, where the boards are, and
    registered by the composition (`wireHost`).
  */
  const moduleHostServices: ModuleHostServices = { ensureBoardFor: boards.ensureBoardFor };

  /*
    Where content lives: the space collection, for anything made on the space's own canvas and for
    anything made with no other home. See `RecordStore.provideContentHomes` — lent, and handed over by
    the composition, because the record store is composed before this one.
  */
  const contentHomes: ContentHomes = {
    forCanvas: (canvas) => (canvas === spaceLandmarks().canvas && spaceRoot() ? spaceRoot() : canvas),
    root: () => spaceRoot(),
  };

  /**
   * Store a file and return the URL that points at it.
   *
   * Images are compressed on the way through, for the reason the profile and space-image paths
   * already do it: a phone photo is several megabytes, and a space's content syncs to every member.
   * Anything else is stored as-is.
   */
  async function uploadFile(file: File, name?: string): Promise<string | null> {
    const profiles = session.backendPorts()?.profiles;
    if (!profiles) return null;
    try {
      const fileData = file.type.startsWith('image/')
        ? await compressImageToFileData(deps.platform.images, file, name ?? file.name)
        : // Non-images go through unchanged. `dataURIToFileData` is the same decode the image path
          // ends with, so both arrive at the port in one shape.
          dataURIToFileData(await fileAsDataURI(file), name ?? file.name);
      return await profiles.uploadFile(uploadOf(fileData));
    } catch (error) {
      console.error('SpaceStore: upload failed', error);
      toasts.error('Could not upload that file.');
      return null;
    }
  }

  const members: Pick<SpaceStore, 'uploadFile' | 'ensureBoardFor' | 'addStateToSpaceBoard'> = {
    uploadFile,
    ...boards,
  };

  return { members, moduleHostServices, contentHomes };
}

export type SpaceContent = ReturnType<typeof createSpaceContent>;
