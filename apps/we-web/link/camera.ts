/**
 * Reads a QR code with the browser's camera, for the link page's "Scan code".
 *
 * The browser's own `BarcodeDetector` reads the frames, so no decoder is shipped; a browser without
 * it (Firefox, Safari) has no camera button and pastes the link, which the page says nothing of: the
 * window offers a button only where the transport has `scan`.
 */

/** The part of the `BarcodeDetector` API read here (it is not in TypeScript's DOM types). */
interface Detector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}
type DetectorConstructor = new (options: { formats: string[] }) => Detector;

/** Whether this browser can read a QR code from its camera. */
export function canScan(scope: {
  BarcodeDetector?: unknown;
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
}): boolean {
  return (
    typeof scope.BarcodeDetector === 'function' && typeof scope.navigator?.mediaDevices?.getUserMedia === 'function'
  );
}

/** Why the camera could not be used, in words a person reads. */
function cameraProblem(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'This browser isn’t allowed to use the camera. Allow it for this site, or paste the link.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'This device has no camera this browser can use. Paste the link instead.';
  }
  return 'Can’t use the camera. Paste the link instead.';
}

/**
 * Shows the camera until a code starting with `prefix` is read (its text), or the person closes it
 * (`null`). Rejects with why the camera could not be used. The camera is off again when this settles.
 */
export async function scanWithCamera(prefix: string): Promise<string | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector: DetectorConstructor }).BarcodeDetector;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  } catch (error) {
    throw new Error(cameraProblem(error));
  }
  const detector = new Detector({ formats: ['qr_code'] });
  const video = document.createElement('video');
  video.className = 'camera';
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close camera';
  const panel = document.createElement('div');
  panel.className = 'camera-panel';
  panel.append(video, close);
  document.body.append(panel);

  let closed = false;
  const closing = new Promise<null>((resolve) => {
    close.addEventListener('click', () => {
      closed = true;
      resolve(null);
    });
  });
  const reading = (async (): Promise<string | null> => {
    await video.play();
    while (!closed) {
      const found = await detector.detect(video).catch(() => []);
      const text = found.map((code) => code.rawValue).find((raw) => raw.startsWith(prefix));
      if (text) return text;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return null;
  })();
  try {
    return await Promise.race([closing, reading]);
  } catch (error) {
    throw new Error(cameraProblem(error));
  } finally {
    closed = true;
    for (const track of stream.getTracks()) track.stop();
    panel.remove();
  }
}
