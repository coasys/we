import qrcode from 'qrcode-generator';

/** Cells of white around the code; the QR standard asks for four. */
const QUIET_ZONE = 4;

/**
 * A QR code of `text` as SVG text: black cells on white, whatever the page's theme (a camera reads
 * dark on light). The type is the smallest that holds the text. `level` is the error correction: medium,
 * or low for a long text on a screen, where larger cells help a camera more.
 */
export function qrSvg(text: string, level: 'L' | 'M' = 'M'): string {
  const code = qrcode(0, level);
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const size = count + QUIET_ZONE * 2;
  const cells: string[] = [];
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) cells.push(`M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${cells.join('')}" fill="#000"/></svg>`
  );
}

/** The `data:` address of the QR code of `text`, for an `<img src>` (the site's policy allows `img-src data:`). */
export function qrDataUri(text: string, level?: 'L' | 'M'): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg(text, level))}`;
}
