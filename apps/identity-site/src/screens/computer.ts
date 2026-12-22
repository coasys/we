import { qrDataUri } from '../qr';
import { node } from '../ui';
import { paragraph, row, show } from './form';

/**
 * Where "Link this computer" leads. The link step (this computer's code, the phone's approval) is a
 * route of its own that another branch fills; this screen only points at it.
 */
export const LINK_ROUTE = '/link';

/**
 * What a computer sees where a phone would create or restore an identity: open the page on the
 * phone (with the page's address as a QR code), or, with an identity already, link this computer
 * from it. It is guidance, not a lock (`device.ts`).
 */
export function showComputerGuidance(root: HTMLElement, address: string): void {
  const qr = node('img', '', 'qr');
  qr.alt = `QR code of ${address}`;
  qr.src = qrDataUri(address);
  const link = node('a', 'Link this computer', 'action');
  link.href = LINK_ROUTE;
  show(
    root,
    'Open Coasys on your phone',
    paragraph('Your identity is made on your phone. Scan this code with its camera, or open this address there.'),
    qr,
    paragraph(address, 'link'),
    paragraph('Already have an identity? Link this computer to it from your phone.'),
    row(link),
  );
}
