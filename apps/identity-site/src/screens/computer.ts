import { actions, beside, linkTo, node, paragraph, quiet, type Stage } from '../look/parts';
import { qrDataUri } from '../qr';

/** Where "Use my ID here" leads. */
export const LINK_ROUTE = '/link';
/** The way to a key for this browser: the same words wherever a person meets it. */
export const USE_HERE = 'Use my ID here';

/** A QR code as a picture. `level` L makes larger cells, for a long text. */
export function qrImage(text: string, alt: string, level: 'L' | 'M' = 'M'): HTMLImageElement {
  const image = node('img', '', 'qr');
  image.alt = alt;
  image.src = qrDataUri(text, level);
  return image;
}

/**
 * What a computer sees where a phone would create or restore an identity: open the page on the phone (with
 * the page's address as a QR code), or, with an identity already, use it in this browser. It is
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
      paragraph('Use it in this browser. You need your phone, and no app on this computer.'),
      actions(linkTo(USE_HERE, LINK_ROUTE)),
    ),
  );
}
