import { describe, expect, it } from 'vitest';

import { type RecorderEnvironment, startRecording } from './recorder';

const RATE = 48_000;

/** A recording over a microphone whose last samples are the ones given. */
function over(samples: () => Float32Array) {
  let at = 0;
  const env = {
    now: () => at,
    MediaRecorder: class {
      mimeType = 'audio/webm';
      start() {}
      stop() {}
    },
    AudioContext: class {
      sampleRate = RATE;
      createAnalyser = () => ({
        fftSize: 2048,
        getFloatTimeDomainData: (out: Float32Array) => out.set(samples().subarray(-out.length)),
      });
      createMediaStreamSource = () => ({ connect() {} });
      close = () => Promise.resolve();
    },
  } as unknown as RecorderEnvironment;
  const session = startRecording({ stream: {} as MediaStream, onChunks: () => {}, env });
  return { session, after: (ms: number) => (at += ms) };
}

/** Silence, with one 10 ms sound that ended `msAgo`. */
function soundEnding(msAgo: number) {
  const samples = new Float32Array(RATE);
  const end = RATE - (msAgo / 1000) * RATE;
  samples.fill(0.5, end - RATE / 100, end);
  return samples;
}

describe('the level', () => {
  it('shows a short sound that fell between two readings', () => {
    const { session, after } = over(() => soundEnding(60));
    after(100);
    expect(session.level()).toBeCloseTo(0.8);
  });

  it('leaves out a sound the reading before it already showed', () => {
    const { session, after } = over(() => soundEnding(120));
    after(100);
    expect(session.level()).toBe(0);
  });
});
