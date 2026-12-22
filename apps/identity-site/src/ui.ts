import type { HostList, HostOption, NoHosts } from './hosts';

/** The words of the frame. Every string goes in through `textContent`; no markup is ever built from data. */
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** A link to another page of this site, shown as a button. */
export function linkTo(text: string, path: string, primary = false): HTMLAnchorElement {
  const element = node('a', text, primary ? 'action primary' : 'action');
  element.href = path;
  return element;
}

/** What to do when there is no host to pick, on the phone and on a computer. */
const NO_HOSTS: Record<NoHosts, { phone: string; computer: string }> = {
  none: {
    phone: 'You have no host yet. Enter the address of one. It joins your list when you connect.',
    computer:
      'You have no host yet. Open the app on your phone and connect to a host there once. Then you can pick it here.',
  },
  unnamed: {
    phone: 'Your list does not say where your host is. Enter its address, or add it under “Your devices” on coasys.id.',
    computer:
      'Your list does not say where your host is. On your phone, open coasys.id and add it under “Your devices”.',
  },
  'not-shared': {
    phone:
      'This phone cannot open your list of hosts. To open it, restore your identity here with your recovery phrase.',
    computer:
      'Your list of hosts is not on this computer yet. On your phone, open coasys.id and “Your devices”, then try again.',
  },
  removed: {
    phone: 'This phone was removed from your list. To see it again, restore your identity with your recovery phrase.',
    computer: 'This computer was removed from your list.',
  },
  failed: {
    phone: 'Your list of hosts did not load. Enter the address of your host.',
    computer: 'Your list of hosts did not load. Enter the address of your host, or try again later.',
  },
};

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

  /** This browser cannot sign in yet: the way to link it. */
  needsLink(text: string): void {
    const actions = node('div', '', 'row');
    actions.append(linkTo('Link this computer', '/link', true));
    this.show(
      'Link this browser',
      node('p', text),
      node('p', 'After you link it, go back to the app and connect again.'),
      actions,
    );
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

  /**
   * The person's go-ahead: one button under the line that names who asks. With no `host`, a field
   * for the host's address comes first, filled with `suggested` if there is one; the answer is the
   * address the person confirmed.
   */
  approve(onApprove: (host: string) => void, host?: string, suggested = ''): void {
    const button = node('button', 'Connect', 'primary');
    button.type = 'button';
    if (host) {
      button.addEventListener('click', () => onApprove(host), { once: true });
      this.show('Connect your Coasys', node('p', `Host: ${host}`), button);
      return;
    }
    this.typed(onApprove, suggested);
  }

  /**
   * The same go-ahead with the person's own hosts to pick from; the first is picked already. One host is
   * shown too, so the person sees where they sign in. A typed address is the way out.
   */
  pick(list: HostList, onApprove: (host: string) => void, suggested = ''): void {
    const other = node('button', 'Use another address', 'small');
    other.type = 'button';
    other.addEventListener('click', () => this.typed(onApprove, suggested), { once: true });
    if (!list.options.length) {
      const text = NO_HOSTS[list.why ?? 'none'][list.canAdd ? 'phone' : 'computer'];
      // On the phone, and where nothing better is known, the address is the next step.
      if (list.canAdd || list.why === 'failed') this.typed(onApprove, suggested, text);
      else this.show('Connect your Coasys', node('p', text), other);
      return;
    }
    let chosen = list.options[0].url;
    const button = node('button', 'Connect', 'primary');
    button.type = 'button';
    button.addEventListener('click', () => onApprove(chosen), { once: true });
    const choices = node('div', '', 'choices');
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-label', 'Your hosts');
    choices.append(...list.options.map((option) => this.choice(option, chosen, (url) => (chosen = url))));
    const actions = node('div', '', 'row');
    actions.append(button, other);
    this.show(
      'Connect your Coasys',
      node('p', list.options.length > 1 ? 'Pick the host to sign in to.' : 'You sign in to this host:'),
      choices,
      actions,
    );
  }

  private choice(option: HostOption, chosen: string, onChoose: (url: string) => void): HTMLElement {
    const label = node('label');
    const input = node('input');
    input.type = 'radio';
    input.name = 'host';
    input.checked = option.url === chosen;
    input.addEventListener('change', () => onChoose(option.url));
    const text = node('span');
    text.append(node('strong', option.name), node('small', option.address));
    if (option.onlyThere) text.append(node('small', 'Works only on the computer that runs it.'));
    label.append(input, text);
    return label;
  }

  /** The go-ahead with a field for the host's address. */
  private typed(onApprove: (host: string) => void, suggested: string, text = ''): void {
    const button = node('button', 'Connect', 'primary');
    button.type = 'button';
    const label = node('label', 'Host address');
    const input = node('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = 'host.example';
    input.value = suggested;
    label.append(input);
    button.addEventListener('click', () => onApprove(input.value), { once: true });
    this.show('Connect your Coasys', ...(text ? [node('p', text)] : []), label, button);
  }
}
