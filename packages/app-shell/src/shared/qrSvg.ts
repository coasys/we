/**
 * A QR code for a short text, as an image address a page can draw.
 *
 * The text is an offer to make a relationship credential: a public key and a one-use number, nothing
 * secret. Drawn here rather than by the backend, so every backend's code looks the same.
 */
import qrcode from 'qrcode-generator';

/** The `<svg>` text of a QR code for `text`, or an empty string when it is too long for a code. */
export function qrSvg(text: string): string {
  if (!text) return '';
  try {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    // Black on white with a quiet margin: a scanner needs the contrast whatever theme draws it.
    return code.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  } catch {
    return '';
  }
}

/** `data:image/svg+xml,…` for `text`, or an empty string when it is too long for a code. */
export function qrSvgUrl(text: string): string {
  const svg = qrSvg(text);
  return svg ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
}
