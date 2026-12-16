/**
 * A voice recording: the microphone through MediaRecorder, a level to draw, and the bytes handed out
 * every second so the outbox can keep them as they come.
 *
 * The microphone comes from the media kernel, never `navigator`, so the manifest's `microphone`
 * permission is what a person agreed to. MediaRecorder and AudioContext are the browser's and are
 * injected, so a test drives a recording with no browser at all.
 */

/** What a recording needs from the browser, beyond the microphone. */
export interface RecorderEnvironment {
  MediaRecorder?: typeof MediaRecorder;
  AudioContext?: typeof AudioContext;
  now?: () => number;
}

/** The formats tried, best first. Safari records only `audio/mp4`. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];

/** How much sound the level can look back over: 170 ms at 48 kHz, longer than the store's 100 ms between readings. */
const LEVEL_SAMPLES = 8192;

export interface RecordingSession {
  /** The MIME type the recording is being made in. */
  mime: string;
  /** Stop and hand back everything recorded. */
  stop: () => Promise<{ chunks: Blob[]; mime: string; durationMs: number }>;
  /** Stop and keep nothing. */
  cancel: () => void;
  /** The loudest input since this was last asked, 0–1. */
  level: () => number;
}

export interface RecordingOptions {
  stream: MediaStream;
  /** Called with every chunk recorded so far, about once a second. */
  onChunks: (chunks: Blob[]) => void;
  env?: RecorderEnvironment;
}

export function startRecording(options: RecordingOptions): RecordingSession {
  const env: RecorderEnvironment = options.env ?? globalThis;
  const Recorder = env.MediaRecorder;
  if (!Recorder) throw new Error('This browser cannot record.');
  const now = env.now ?? (() => performance.now());
  const { stream } = options;

  const type = TYPES.find((t) => Recorder.isTypeSupported?.(t)) ?? '';
  const recorder = new Recorder(stream, type ? { mimeType: type } : undefined);
  const chunks: Blob[] = [];
  const started = now();

  // The level, from an analyser on the same stream. Missing where there is no AudioContext.
  let read = () => 0;
  let close = () => {};
  if (env.AudioContext) {
    try {
      const ctx = new env.AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = LEVEL_SAMPLES;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(LEVEL_SAMPLES);
      let readAt = now();
      // The loudest moment since the last reading, so a short sound between two readings still shows.
      read = () => {
        analyser.getFloatTimeDomainData(samples);
        const at = now();
        const since = Math.ceil(((at - readAt) / 1000) * ctx.sampleRate);
        readAt = at;
        let peak = 0;
        for (let i = Math.max(0, LEVEL_SAMPLES - since); i < LEVEL_SAMPLES; i++)
          peak = Math.max(peak, Math.abs(samples[i]));
        return Math.min(1, peak * 1.6);
      };
      close = () => void ctx.close().catch(() => undefined);
    } catch {
      // No level, still a recording.
    }
  }

  recorder.ondataavailable = (e: BlobEvent) => {
    if (e.data.size) chunks.push(e.data);
    options.onChunks([...chunks]);
  };
  recorder.start(1000);

  const finish = () => {
    close();
    stream.getTracks().forEach((t) => t.stop());
  };
  const mime = () => (recorder.mimeType || type || 'audio/webm').split(';')[0];

  return {
    mime: mime(),
    level: read,
    stop: () =>
      new Promise((resolve) => {
        const durationMs = now() - started;
        recorder.onstop = () => {
          finish();
          resolve({ chunks: [...chunks], mime: mime(), durationMs });
        };
        if (recorder.state === 'inactive') recorder.onstop(new Event('stop'));
        else recorder.stop();
      }),
    cancel: () => {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      finish();
    },
  };
}

/** The file extension a recording of this type is named with. */
export function extensionFor(mime: string): string {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg')) return 'mp3';
  return 'webm';
}
