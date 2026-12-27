import type { SchemaNode } from '@we/schema-shared';

/** Where each capture lands: under `parent` when the part is given one, otherwise on its own. */
const SUBMIT = '(parent ? { parent: parent } : {})';

/**
 * The capture bar wired to this module: hold to speak (flick up to lock, slide away to cancel), tap
 * for a photo or a film, or attach a file. Each capture waits in the outbox until it lands as its
 * block — an `AudioBlock`, `ImageBlock`, `VideoBlock` or `FileBlock` — under `parent` if the part is
 * given one. Words are left out: what typed words become is a template's choice, not this module's.
 */
export const bar: SchemaNode = {
  type: 'Column',
  props: { width: '100%', gap: 'related' },
  children: [
    {
      type: 'CaptureBar',
      props: {
        label: 'Capture',
        kinds: ['voice', 'photo', 'video', 'file'],
        placeholder: 'Hold to speak, or add a photo, film or file',
        recording: { $: 'modules.capture.recording' },
        locked: { $: 'modules.capture.locked' },
        elapsedMs: { $: 'modules.capture.elapsedMs' },
        levels: { $: 'modules.capture.levels' },
        notice: { $: 'modules.capture.error' },
        onVoiceStart: { $invoke: 'modules.capture.start', args: [{ $: `{ submit: ${SUBMIT} }` }] },
        onVoiceLock: { $invoke: 'modules.capture.lock' },
        onVoiceSend: { $invoke: 'modules.capture.send' },
        onVoiceCancel: { $invoke: 'modules.capture.cancel' },
        onFiles: { $invoke: 'modules.capture.attach', args: [{ $: 'event' }, { $: `{ submit: ${SUBMIT} }` }] },
      },
    },
  ],
};
