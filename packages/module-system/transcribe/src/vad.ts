/**
 * The voice-activity thresholds the worklet runs with, and how often it reports its level — shared
 * by the call's transcription (`store.ts`) and dictation (`dictation.ts`), so speech one hears is
 * speech the other hears.
 */

/**
 * Flux's *effective* voice-activity thresholds, which are not the ones in its defaults file.
 *
 * `audio-processor.js` declares one set and `TranscriberWidget.vue` overwrites it over the port the
 * moment it starts, so the shipped defaults are dead values that Flux never runs with. Porting the
 * file faithfully therefore reproduced roughly double the real thresholds, and the symptom was
 * having to speak up to be heard at all.
 *
 * Sent rather than baked into the worklet source so the two stay distinguishable: the source keeps
 * the upstream defaults it was ported from, and this is the deliberate override — the same shape
 * Flux uses, and the place to tune from.
 */
export const VAD = {
  /**
   * 0.08 in the defaults, 0.04 in Flux. Onset is the one that decides whether normal speech
   * registers at all, and even Flux's number wanted a raised voice at ordinary mic distance.
   */
  speechOnsetThreshold: 0.025,
  /** 0.05 in the defaults. Too high and a sentence is cut at its quieter moments. */
  silenceThreshold: 0.015,
  /** 12 in the defaults — ~32ms of held speech rather than ~16ms. */
  onsetHoldFrames: 6,
  /** 8000 in the defaults. Largely academic either way, since pre-roll already fills the buffer. */
  minUtteranceSamples: 2400,
  /**
   * 0.04 in the defaults — the same figure as the onset threshold, but measured across the whole
   * utterance rather than one frame, and the utterance carries 500ms of pre-roll and up to 500ms of
   * trailing silence. So the old value was the real floor: quiet speech could open an utterance and
   * still be dropped on the way out. Lowered in step with onset, and kept above zero because the
   * hallucination it exists to prevent is real — a near-silent segment makes Whisper invent "you".
   */
  minUtteranceRms: 0.02,
};

/**
 * How often the worklet reports the level it is measuring, in audio frames.
 *
 * ~64ms at 128 samples / 48 kHz. Fast enough to look live, slow enough that the meter is not posting
 * a message every 2.7ms across a thread boundary for a bar a few pixels wide.
 */
export const LEVEL_EVERY_FRAMES = 24;
