import { actions, beside, linkTo, node, paragraph, quiet, type Stage } from '../look/parts';
import { qrDataUri } from '../qr';

/** Where "Link this computer" leads. */
export const LINK_ROUTE = '/link';

/** A QR code as a picture. `level` L makes larger cells, for a long text. */
export function qrImage(text: string, alt: string, level: 'L' | 'M' = 'M'): HTMLImageElement {
  const image = node('img', '', 'qr');
  image.alt = alt;
  image.src = qrDataUri(text, level);
  return image;
}

/**
 * What a computer sees where a phone would create or restore an identity: open the page on the phone (with
 * the page's address as a QR code), or, with an identity already, link this computer from it. It is
 * guidance, not a lock (`device.ts`).
 */
export function showComputerGuidance(stage: Stage, address: string): void {
  stage.show(
    'Do this on your phone',
    beside(
      qrImage(address, `QR code of ${address}`),
      paragraph('Scan this code with your phone, or open this address there:'),
      node('p', address.replace(/^https:\/\//, ''), 'address'),
      quiet('No phone? Use the Coasys desktop app.'),
      node('h2', 'Already have an ID?'),
      actions(linkTo('Link this computer', LINK_ROUTE)),
    ),
  );
}
