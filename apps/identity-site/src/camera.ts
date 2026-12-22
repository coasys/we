import decodeQR from 'qr/decode.js';

/** Why the camera gives no picture, for the text the person reads. */
export type CameraProblem = 'none' | 'denied' | 'failed';

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(`camera: ${problem}`);
    this.name = 'CameraError';
  }
}

/** The longer side of the frame the decoder reads: enough for the code, and quick on a phone. */
const FRAME_SIZE = 960;
const EVERY_MS = 120;

/**
 * Opens the back camera in `video` and calls `onText` with the text of each QR code it sees, until the
 * returned function stops the camera. Decoded here, on the page: iOS Safari has no `BarcodeDetector`, and
 * one decoder for every browser is one thing to check. No picture leaves this function.
 */
export async function scan(video: HTMLVideoElement, onText: (text: string) => void): Promise<() => void> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('none');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } },
      audio: false,
    });
  } catch (failure) {
    const { name } = failure as DOMException;
    throw new CameraError(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'none' : 'failed');
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  try {
    if (!context) throw new Error('no canvas');
    // iOS Safari plays a camera inside the page only with both.
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
  } catch {
    stop();
    throw new CameraError('failed');
  }

  const look = () => {
    if (stopped) return;
    const text = read(video, canvas, context);
    if (text) onText(text);
    if (!stopped) timer = setTimeout(look, EVERY_MS);
  };
  look();
  return stop;
}

function read(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
): string | undefined {
  const { videoWidth, videoHeight } = video;
  if (!videoWidth || !videoHeight) return undefined;
  const scale = Math.min(1, FRAME_SIZE / Math.max(videoWidth, videoHeight));
  canvas.width = Math.round(videoWidth * scale);
  canvas.height = Math.round(videoHeight * scale);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    return decodeQR(context.getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    // The decoder throws for a picture with no readable code.
    return undefined;
  }
}
