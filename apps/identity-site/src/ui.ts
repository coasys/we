import { drawLinkBrowser, KIND_WORDS, type LinkBrowserOffer } from '@coasys/identity-portal';

import type { PickerDevice } from './record';

/** The words of the frame. Every string goes in through `textContent`; no markup is ever built from data. */
export const TOO_OLD = 'This browser is too old for Coasys';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** The host (and port) of an executor address, or the address as it is when it does not parse. */
function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/** The one screen of the frame. Each call replaces what the person sees. */
export class Screen {
  private originLine?: HTMLElement;

  constructor(private readonly root: HTMLElement) {}

  private show(title: string, ...parts: HTMLElement[]): void {
    this.root.replaceChildren(...(this.originLine ? [this.originLine] : []), node('h1', title), ...parts);
  }

  message(title: string, text = ''): void {
    this.show(title, ...(text ? [node('p', text)] : []));
  }

  /** The line that names who is asking: the exact origin the browser reported, never a name the app chose. It stays on every screen after this call. */
  askedBy(appName: string, origin: string, asks: string, uncheckedCover = false): void {
    const cover = uncheckedCover ? " This browser can't check that no other page covers this window." : '';
    this.originLine = node(
      'p',
      `${appName} at ${origin} wants to connect to your Coasys. It asks for ${asks}.${cover}`,
      'origin',
    );
  }

  /** The screen of a request that was refused: it names nobody, because nobody was verified. */
  refused(): void {
    this.originLine = undefined;
    this.message('Request refused', 'This page may not ask to connect.');
  }

  link(offer: LinkBrowserOffer, onCancel: () => void): void {
    // The portal draws its own title and lead.
    const body = document.createElement('div');
    drawLinkBrowser(body, offer, onCancel);
    this.root.replaceChildren(...(this.originLine ? [this.originLine] : []), body);
  }

  match(code: string): void {
    this.show(
      'Compare this code',
      node('p', code, 'match'),
      node('p', 'It must be the same on the device that holds your identity.'),
    );
  }

  picker(devices: PickerDevice[], onPick: (device: PickerDevice) => void): void {
    const list = node('div', '', 'devices');
    for (const device of devices) {
      // The address is what the login is signed for: the record's name alone could label any executor.
      const button = node(
        'button',
        `${device.name} · ${KIND_WORDS[device.kind] ?? device.kind} · ${hostOf(device.address)}`,
      );
      button.type = 'button';
      button.addEventListener('click', () => onPick(device));
      list.append(button);
    }
    this.show('Choose where your Coasys is', list);
  }
}
