/** The words of the frame. Every string goes in through `textContent`; no markup is ever built from data. */
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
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

  /** The person's go-ahead: one button under the line that names who asks. */
  approve(onApprove: () => void): void {
    const button = node('button', 'Connect');
    button.type = 'button';
    button.addEventListener('click', () => onApprove(), { once: true });
    this.show('Connect your Coasys', button);
  }
}
