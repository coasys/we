/**
 * A QR code for a short text, drawn in the identity window's own bundle: its CSP forbids the network
 * and the window imports nothing but this package.
 *
 * The text is a handover code: public data that opens nothing without the guardian's own device.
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
