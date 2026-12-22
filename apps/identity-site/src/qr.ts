import qrcode from 'qrcode-generator';

/** Cells of white around the code; the QR standard asks for four. */
const QUIET_ZONE = 4;

/**
 * A QR code of `text` as SVG text: black cells on white, whatever the page's theme (a camera reads
 * dark on light). The error correction is medium, the type the smallest that holds the text.
 */
export function qrSvg(text: string): string {
  const code = qrcode(0, 'M');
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
export function qrDataUri(text: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg(text))}`;
}
