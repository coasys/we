/**
 * Dictation refuses to start, in words a person can act on, when there is nothing to listen with —
 * before it opens anything. What it does once listening needs an audio thread, which the browser
 * harness has and this does not; the worklet's own decisions are tested in `workletSource.test.ts`.
 */
import type { TranscriptionPort } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { DictationUnavailable, startDictation } from './dictation';

const port = (models: { id: string; ready: boolean; isDefault?: boolean }[], available = true) =>
  ({
    available: () => available,
    models: () => Promise.resolve(models),
    open: vi.fn(),
  }) as unknown as TranscriptionPort & { open: ReturnType<typeof vi.fn> };

const start = (transcription: TranscriptionPort) =>
  startDictation({ transcription, audio: {} as MediaStream, onText: () => {} });

describe('dictation', () => {
  it('says so when the node cannot transcribe at all', async () => {
    await expect(start(port([], false))).rejects.toThrow(DictationUnavailable);
  });

  it('says there is no speech model, rather than listening to nothing', async () => {
    const transcription = port([]);
    await expect(start(transcription)).rejects.toThrow(/no speech model/);
    expect(transcription.open).not.toHaveBeenCalled();
  });

  it('says the model is not ready yet', async () => {
    await expect(start(port([{ id: 'whisper', ready: false }]))).rejects.toThrow(/not ready/);
  });
});
