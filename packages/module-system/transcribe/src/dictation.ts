/**
 * Dictation: what one person says into their microphone, as text, with no call around it.
 *
 * The call's transcription (`store.ts`) listens to the microphone a call publishes and writes what
 * everybody says into the space, through hours of a meeting: it reconnects a stream that drops, holds
 * what is said meanwhile, and keeps a backlog for a model that falls behind. Dictation is a person
 * talking to something on their own screen for a sentence or two — the space's assistant — so it
 * keeps none of that: an utterance that fails is lost and said so, and the person says it again.
 *
 * What it shares with the call is what decides where an utterance ends: the same worklet, run with
 * the same thresholds (`vad.ts`), so speech that a call hears is speech dictation hears.
 *
 * It never publishes the stream: a microphone opened for dictation must not reach a call, where the
 * call's transcription would hear it a second time.
 */
import type { TranscriptionPort, TranscriptionStream } from '@we/backend-shared';

import { LEVEL_EVERY_FRAMES, VAD } from './vad';
import { WORKLET_NAME, WORKLET_SOURCE } from './workletSource';

type WorkletMessage = { kind: 'utterance'; audio: Float32Array } | { kind: 'level'; rms: number; speaking: boolean };

export interface DictationOptions {
  transcription: TranscriptionPort;
  /** The microphone, opened by the caller and stopped by it: dictation only listens. */
  audio: MediaStream;
  /** Each utterance, as the model heard it. */
  onText: (text: string) => void;
  /** How loud the microphone is, and whether this counts as speech — for a meter. */
  onLevel?: (rms: number, speaking: boolean) => void;
  /** An utterance that could not be transcribed. Dictation goes on listening. */
  onError?: (error: unknown) => void;
}

export interface Dictation {
  /** Stop listening. Resolves once what was already said has been transcribed. */
  stop(): Promise<void>;
}

/** How long a stop waits for the half-said sentence the worklet sends when its input goes. */
const FLUSH_MS = 250;

/** Why dictation could not start, in words for the person. */
export class DictationUnavailable extends Error {}

/** Start listening. Rejects with {@link DictationUnavailable} when there is no model to listen with. */
export async function startDictation(options: DictationOptions): Promise<Dictation> {
  const { transcription } = options;
  if (transcription.available?.() === false) throw new DictationUnavailable('This node cannot turn speech into text.');
  const models = await transcription.models();
  if (models.length === 0)
    throw new DictationUnavailable('There is no speech model yet. One can be added in the app’s settings.');
  const ready = models.filter((m) => m.ready);
  if (ready.length === 0) throw new DictationUnavailable('The speech model is not ready yet. Try again in a moment.');
  const model = ready.find((m) => m.isDefault) ?? ready[0];

  let stream: TranscriptionStream | null = null;
  let context: AudioContext | null = null;
  try {
    stream = await transcription.open(model.id, options.onText);
    context = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
    try {
      await context.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (cause) {
    await context?.close().catch(() => {});
    await stream?.close().catch(() => {});
    throw cause;
  }

  const node = new AudioWorkletNode(context, WORKLET_NAME);
  node.port.postMessage({ ...VAD, levelEveryFrames: LEVEL_EVERY_FRAMES });
  const source = context.createMediaStreamSource(options.audio);
  // Not connected to the destination: a listener, and the speakers would echo the person back.
  source.connect(node);

  // One utterance at a time, in the order said.
  let feeding: Promise<void> = Promise.resolve();
  const open = stream;
  node.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
    if (event.data.kind === 'level') {
      options.onLevel?.(event.data.rms, event.data.speaking);
      return;
    }
    const audio = event.data.audio;
    feeding = feeding.then(() => open.feed(audio)).catch((error: unknown) => options.onError?.(error));
  };

  let stopped: Promise<void> | null = null;
  return {
    stop() {
      stopped ??= (async () => {
        // The input first: the worklet sends what it has of a sentence cut off when its input goes,
        // and is given a moment to.
        source.disconnect();
        await new Promise((resolve) => setTimeout(resolve, FLUSH_MS));
        node.port.close();
        node.disconnect();
        options.onLevel?.(0, false);
        await feeding;
        await context.close().catch(() => {});
        await open.close().catch(() => {});
      })();
      return stopped;
    },
  };
}
