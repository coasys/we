/**
 * A photo made fit to keep: turned the right way up, kept no larger than it needs to be, and without
 * the camera's metadata.
 *
 * Drawing a picture onto a canvas and encoding the canvas keeps only the pixels — the EXIF, with the
 * phone's model, its serial and where it was, is left behind, which is the point. `createImageBitmap`
 * applies the EXIF orientation as it decodes (`imageOrientation: 'from-image'` is the default in
 * every current browser), so the pixels drawn are already upright. What the photo said about when and
 * where is read first (`exif.ts`) and kept beside it as fields the template chose, never in the file.
 *
 * Browser-only, and optional: where there is no canvas to draw on, or the picture cannot be decoded
 * (a HEIC on a browser that cannot read one), the original is kept as it was and the caller is told.
 */

/** The longest side a kept photo is given. Phones take 4000 px; nothing in WE draws one larger than this. */
export const MAX_SIDE = 2560;

export interface CleanedPhoto {
  blob: Blob;
  /** False when the photo could not be redrawn and is the original, metadata and all. */
  cleaned: boolean;
}

export async function cleanPhoto(file: Blob, maxSide = MAX_SIDE): Promise<CleanedPhoto> {
  const g = globalThis as { createImageBitmap?: typeof createImageBitmap; OffscreenCanvas?: typeof OffscreenCanvas };
  if (!g.createImageBitmap || !g.OffscreenCanvas) return { blob: file, cleaned: false };
  try {
    const bitmap = await g.createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new g.OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, cleaned: false };
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    // A PNG stays a PNG (it may be a screenshot with transparency); anything else becomes a JPEG.
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await canvas.convertToBlob({ type, quality: 0.88 });
    return { blob, cleaned: true };
  } catch {
    return { blob: file, cleaned: false };
  }
}
