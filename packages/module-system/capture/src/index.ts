/**
 * Capture — voice, photos, films and files taken on this device, kept on it until the backend has
 * them, and turned into whatever record the template asks for once they land.
 *
 * Three parts, each its own file:
 *
 *  - **The recording** (`recorder.ts`): the microphone through MediaRecorder, its bytes written to
 *    the device every few seconds, a level to draw, and the laps of a moment.
 *  - **The outbox** (`outbox.ts`): every capture waits in IndexedDB until its bytes are stored and
 *    its record made, survives a reload and carries on; a recording the page closed on is kept as a
 *    draft.
 *  - **The photo** (`exif.ts`, `photo.ts`): when and where it was taken read from its EXIF, then the
 *    picture redrawn upright and without the camera's metadata.
 *
 * The store never draws anything. A capture bar (`CaptureBar` in the design system) owns the gestures
 * — hold to speak, flick up to lock, slide to cancel, tap to film — and emits events; a template wires
 * those to this store's actions, and says with `submit` what record each capture becomes. So a chat
 * composer, a field-notes photo logger and an archive's recorder are the same module with different
 * templates.
 *
 * The bytes go through the files kernel, to the same store a block's own file fields are uploaded to,
 * so an `AudioBlock` made here plays wherever an uploaded one does.
 */
import { defineModule, type ModuleDefinition, type ModuleHost, type ModuleStoreDeps } from '@we/module-shared';

import { bar } from './Bar.schema';
import { item, panel } from './Panel.schema';
import { createCaptureStore } from './store';

export { readPhotoFacts, type PhotoFacts } from './exif';
export {
  type CaptureKind,
  type CaptureSubmit,
  createOutbox,
  indexedDbStorage,
  memoryStorage,
  type Outbox,
  type OutboxItem,
  type OutboxStatus,
  type OutboxStorage,
} from './outbox';
export {
  type AttachOptions,
  type CaptureItem,
  createCaptureStore,
  kindOf,
  recordFor,
  type StartOptions,
} from './store';

export const captureModule: ModuleDefinition = defineModule({
  manifest: {
    id: 'capture',
    name: 'Capture',
    description: 'Record voice, take photos and films, and attach files — kept on this device until they are sent.',
    icon: 'microphone',
    requires: { kernels: ['media', 'files', 'records'], permissions: ['microphone', 'camera'] },
  },
  contributes: {
    parts: {
      bar: {
        node: bar,
        control: true,
        label: 'Capture bar',
        description:
          'Hold to speak, tap for a photo or film, or attach a file: each lands as its block once sent, waiting on this device until then.',
        inputs: {
          parent: {
            description: 'optional: { id, relation, entity } — the record each capture is put under',
          },
        },
      },
      item: {
        node: item,
        control: true,
        label: 'Outbox item',
        description: 'One capture waiting to be sent: its name, where it is, and Send or Discard when it needs a say.',
        inputs: { row: { description: 'an item from modules.capture.items' } },
      },
    },
    panels: [
      { name: 'outbox', title: 'Outbox', icon: 'tray-arrow-up', node: panel, bid: { edge: 'right', size: 'sm' } },
    ],
  },
  createStore: (deps: ModuleStoreDeps) => createCaptureStore(deps),
});

/** The one factory shape every module package exports — the generated registry imports it. */
export const createModule = (_host: ModuleHost): ModuleDefinition => captureModule;
