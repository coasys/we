import type { HostList, HostOption, NoHosts } from '../hosts';
import {
  actions,
  appCard,
  button,
  caution,
  choices,
  field,
  form,
  items,
  linkTo,
  paragraph,
  problem,
  quiet,
  type Stage,
} from '../look/parts';

/** What to do when there is no host to pick, on the phone and on a computer. */
const NO_HOSTS: Record<NoHosts, { phone: string; computer: string }> = {
  none: {
    phone: 'You have no host yet. Enter the address of one. It joins your list when you sign in.',
    computer:
      'You have no host yet. Open the app on your phone and sign in to a host there once. Then you can pick it here.',
  },
  unnamed: {
    phone: 'Your list does not say where your host is. Enter its address, or add it on your page at coasys.id.',
    computer: 'Your list does not say where your host is. On your phone, open coasys.id and add its address.',
  },
  'not-shared': {
    phone: 'This phone cannot open your list of hosts. To open it, type your 12 words at coasys.id/restore.',
    computer: 'Your list of hosts is not on this computer yet. Open coasys.id on your phone, then try again.',
  },
  removed: {
    phone: 'This phone was removed from your list. To see it again, bring your ID back with your 12 words.',
    computer: 'This computer was removed from your list.',
  },
  failed: {
    phone: 'Your list of hosts did not load. Enter the address of your host.',
    computer: 'Your list of hosts did not load. Enter the address of your host, or try again later.',
  },
};

/** The one screen of `/connect`. Each call replaces what the person sees. */
export class Screen {
  private app = '';
  private asks: HTMLElement[] = [];

  constructor(readonly stage: Stage) {}

  message(title: string, text = ''): void {
    this.stage.show(title, ...(text ? [paragraph(text)] : []));
  }

  failed(text: string): void {
    this.stage.show('Could not sign in', problem(text), paragraph('Go back to the app and try again.'));
  }

  /** This browser cannot sign in any more. `onLink` links it in this window; without it the way is a link. */
  needsLink(text: string, onLink?: () => void): void {
    this.stage.show(
      'Link this computer',
      paragraph(text),
      ...(onLink ? [] : [paragraph('After you link it, go back to the app and sign in again.')]),
      actions(onLink ? button('Link this computer', onLink, 'main') : linkTo('Link this computer', '/link', 'main')),
    );
  }

  /**
   * Who is asking: the name this site's list gives the app and the exact origin the browser reported, never a
   * name the app chose. Both stay above every screen after this call; what the app asks for is on the screen
   * with the go-ahead, whole.
   */
  askedBy(appName: string, origin: string, asks: string, uncheckedCover = false): void {
    this.app = appName;
    this.stage.above = appCard(appName, origin);
    this.asks = [
      paragraph(`It asks for ${asks}. It never gets your 12 words or your keys.`),
      ...(uncheckedCover ? [quiet('This browser can’t check that no other page covers this window.')] : []),
    ];
  }

  /** The screen of a request that was refused: it names nobody, because nobody was verified. */
  refused(): void {
    this.stage.above = undefined;
    this.message('Request refused', 'This page may not ask to sign you in.');
  }

  private ask(...parts: HTMLElement[]): void {
    this.stage.show(`Sign in to ${this.app}?`, ...this.asks, ...parts);
  }

  /**
   * The person's go-ahead: one button under who asks and what for. With no `host`, a field for the host's
   * address comes first, filled with `suggested` if there is one; the answer is the address the person confirmed.
   */
  approve(onApprove: (host: string) => void, host?: string, suggested = ''): void {
    if (!host) return this.typed(onApprove, suggested);
    this.ask(
      items({ icon: 'server', title: host, details: ['You sign in at this host'] }),
      actions(once('Sign in', () => onApprove(host))),
    );
  }

  /**
   * The same go-ahead with the person's own hosts to pick from; the first is picked already. One host is
   * shown too, so the person sees where they sign in. A typed address is the way out.
   */
  pick(list: HostList, onApprove: (host: string) => void, suggested = ''): void {
    const other = button('Use another address', () => this.typed(onApprove, suggested), 'txt');
    if (!list.options.length) {
      const text = NO_HOSTS[list.why ?? 'none'][list.canAdd ? 'phone' : 'computer'];
      // On the phone, and where nothing better is known, the address is the next step.
      if (list.canAdd || list.why === 'failed') this.typed(onApprove, suggested, text);
      else this.ask(caution(text), actions(other));
      return;
    }
    const picker = choices(
      'radio',
      'Your hosts',
      list.options.map((option, i) => ({
        value: option.url,
        title: option.name,
        details: detailsOf(option),
        chosen: i === 0,
      })),
    );
    this.ask(
      quiet(list.options.length > 1 ? 'Pick the host to sign in at.' : 'You sign in at this host:'),
      picker.element,
      actions(
        once('Sign in', () => onApprove(picker.chosen()[0])),
        other,
      ),
    );
  }

  /** The go-ahead with a field for the host's address. */
  private typed(onApprove: (host: string) => void, suggested: string, text = ''): void {
    const where = field('Host address', { inputMode: 'url', value: suggested });
    where.input.placeholder = 'host.example';
    let gone = false;
    const go = (): void => {
      if (gone) return;
      if (!where.input.value.trim()) return where.input.focus();
      gone = true;
      onApprove(where.input.value);
    };
    this.ask(...(text ? [caution(text)] : []), form('Sign in', go, where.label));
  }
}

/** A step that can be taken once. */
function once(text: string, go: () => void): HTMLButtonElement {
  const element = button(
    text,
    () => {
      element.disabled = true;
      go();
    },
    'main',
  );
  return element;
}

const detailsOf = ({ address, onlyThere }: HostOption): string[] => [
  address,
  onlyThere ? 'Works only on the computer that runs it.' : '',
];
