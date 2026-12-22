/**
 * What the person is asked while this page connects: to link this browser to their identity (a code
 * to scan on a device that holds it, then the match code to compare) and to choose which of their
 * devices to sign in to. One small dialog over the page; every word on it is set as text, and the QR
 * code is parsed as an SVG document, never written as markup.
 */
import { qrSvg } from './link';
import type { PickerDevice } from './record';

export interface ConnectPrompts {
  /**
   * Shows the link offer: the device string to scan or paste on a device that holds the identity.
   * `cancel` runs when the person cancels; it ends the link.
   */
  offer(link: string, cancel: () => void): void;
  /** Shows the code to compare with the one the holder shows; `cancel` as for `offer`. */
  match(code: string, cancel: () => void): void;
  /** Lists the devices and settles with the one the person picks; rejects when they cancel or `signal` aborts. */
  pick(devices: PickerDevice[], signal: AbortSignal): Promise<PickerDevice>;
  /** Takes the dialog away. */
  close(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  text?: string,
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function qrNode(doc: Document, text: string): Node | undefined {
  const parsed = new DOMParser().parseFromString(qrSvg(text), 'image/svg+xml');
  const svg = parsed.documentElement;
  if (svg.localName !== 'svg') return undefined;
  const node = doc.importNode(svg, true);
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', 'Code to scan with your other device');
  node.style.width = '12rem';
  return node;
}

export function createConnectPrompts(doc: Document = document): ConnectPrompts {
  let dialog: HTMLElement | undefined;
  /** What had the focus before the dialog, and the page content the dialog made inert. */
  let opener: HTMLElement | undefined;
  let behind: Element[] = [];

  const focusable = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]')];

  function show(...content: Node[]): HTMLElement {
    const next = element(doc, 'div', undefined, {
      role: 'dialog',
      'aria-modal': 'true',
      'data-we-connect': '',
      style:
        'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;' +
        'justify-content:center;gap:12px;padding:24px;background:rgba(0,0,0,.6);color:#fff;font-family:system-ui,sans-serif;text-align:center',
    });
    next.append(...content);
    // Tab stays inside the dialog.
    next.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const items = focusable(next);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && doc.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    if (dialog) dialog.replaceWith(next);
    else {
      opener = doc.activeElement instanceof HTMLElement ? doc.activeElement : undefined;
      behind = [...doc.body.children].filter((el) => !el.hasAttribute('inert'));
      for (const el of behind) el.setAttribute('inert', '');
      doc.body.append(next);
    }
    dialog = next;
    // The focus goes to the dialog's first control, also when a new screen replaces the old one.
    focusable(next)[0]?.focus();
    return next;
  }

  function close(): void {
    if (!dialog) return;
    dialog.remove();
    dialog = undefined;
    for (const el of behind) el.removeAttribute('inert');
    behind = [];
    opener?.focus();
    opener = undefined;
  }

  /** A Cancel button that takes the dialog away and runs `cancel`. */
  function cancelButton(cancel: () => void): HTMLButtonElement {
    const button = element(doc, 'button', 'Cancel', { type: 'button', 'data-we-cancel': '' });
    button.addEventListener('click', () => {
      close();
      cancel();
    });
    return button;
  }

  return {
    offer(link, cancel) {
      const nodes: Node[] = [
        element(doc, 'h2', 'Link this browser'),
        element(doc, 'p', 'Scan this code with your other device.'),
      ];
      const qr = qrNode(doc, link);
      if (qr) nodes.push(qr);
      nodes.push(element(doc, 'code', link, { style: 'max-width:100%;overflow-wrap:anywhere;font-size:.75rem' }));
      show(...nodes, cancelButton(cancel));
    },

    match(code, cancel) {
      show(
        element(doc, 'p', 'Check the code matches on both devices.'),
        element(doc, 'strong', code, { 'data-we-match': '', style: 'font-size:2rem;letter-spacing:.2em' }),
        cancelButton(cancel),
      );
    },

    pick(devices, signal) {
      return new Promise<PickerDevice>((resolve, reject) => {
        if (signal.aborted) {
          reject(new Error('Sign-in was cancelled'));
          return;
        }
        const finish = (settle: () => void) => {
          signal.removeEventListener('abort', onAbort);
          close();
          settle();
        };
        const onAbort = () => finish(() => reject(new Error('Sign-in was cancelled')));
        signal.addEventListener('abort', onAbort, { once: true });

        const list = element(doc, 'ul', undefined, { style: 'list-style:none;padding:0;display:grid;gap:8px' });
        for (const device of devices) {
          const choose = element(doc, 'button', `${device.name}`, { type: 'button', 'data-we-device': device.keyId });
          choose.addEventListener('click', () => finish(() => resolve(device)));
          const item = element(doc, 'li');
          item.append(choose);
          list.append(item);
        }
        const cancel = cancelButton(() => finish(() => reject(new Error('Sign-in was cancelled'))));
        show(element(doc, 'h2', 'Choose a device to sign in to'), list, cancel);
      });
    },

    close,
  };
}
