import type { HostList, HostOption, NoHosts } from '../hosts';
import { hostUrl } from '../hostUrl';
import {
  actions,
  appCard,
  bold,
  button,
  caution,
  choices,
  field,
  form,
  linkTo,
  node,
  paragraph,
  problem,
  quiet,
  type Stage,
} from '../look/parts';
import { LINK_ROUTE, USE_HERE } from './computer';

/** What to do when there is no host to pick, on the phone and on a computer. */
const NO_HOSTS: Record<NoHosts, { phone: string; computer: string }> = {
  none: {
    phone: 'You have no host yet. Enter the address of one.',
    computer: 'You have no host yet. Sign in to a host on your phone once. Then you can pick it here.',
  },
  unnamed: {
    phone: 'Your list has no address for your host. Enter it here.',
    computer: 'Your list has no address for your host. Add its address at coasys.id on your phone.',
  },
  'not-shared': {
    phone: 'This phone cannot open your list of hosts. Type your 12 words at coasys.id/restore to open it.',
    computer: 'Your hosts are not in this browser yet. Open coasys.id on your phone, then try again.',
  },
  removed: {
    phone: 'This phone was removed from your list. Bring your ID back with your 12 words to see it.',
    computer: 'This browser was removed from your list.',
  },
  failed: {
    phone: 'Your hosts did not load. Enter the address of one.',
    computer: 'Your hosts did not load. Enter the address of one, or try again later.',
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

  /** Why it did not work. `onBack` tells the app, once the person has read it. */
  failed(text: string, onBack: () => void): void {
    const back = (): void => {
      onBack();
      this.message('You can close this window');
    };
    this.stage.show('Could not sign in', problem(text), actions(button('Back to the app', back, 'main')));
  }

  /** This browser cannot sign in any more. `onLink` links it in this window; without it the way is a link. */
  needsLink(text: string, onLink?: () => void): void {
    this.stage.show(
      'Use your ID in this browser',
      paragraph(text),
      ...(onLink ? [] : [paragraph('After that, go back to the app and sign in again.')]),
      actions(onLink ? button(USE_HERE, onLink, 'main') : linkTo(USE_HERE, LINK_ROUTE, 'main')),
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
      paragraph(`It asks for ${asks}.`),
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
   * The person's go-ahead, with their own hosts to pick from; the first is picked already. One host is shown too, so
   * the person sees where they sign in. A typed address is the way out. `named` is the host an app's message
   * names: one of their own is picked already, and any other one is shown as what it is, and never picked for them. The
   * answer is what `hostUrl` made of the address, which is also what the person read.
   */
  pick(
    list: HostList,
    onPick: (host: string) => void,
    { named, suggested = '' }: { named?: string; suggested?: string } = {},
  ): void {
    const typed = (text = '') => this.typed(onPick, suggested, text);
    const other = button('Use another address', () => typed(), 'txt');
    const own = list.options.map((option) => ({ ...option, url: hostUrl(option.url) }));
    const foreign = named !== undefined && !own.some(({ url }) => url === named) ? named : undefined;
    if (!own.length && !foreign) {
      const text = NO_HOSTS[list.why ?? 'none'][list.canAdd ? 'phone' : 'computer'];
      // On the phone, and where nothing better is known, the address is the next step.
      if (list.canAdd || list.why === 'failed') typed(text);
      else this.ask(caution(text), actions(other));
      return;
    }
    const first = own.some(({ url }) => url === named) ? named : own[0]?.url;
    const picker = choices('radio', own.length ? 'Your hosts' : 'Hosts', [
      ...own.map((option) => ({
        value: option.url,
        title: option.name,
        details: detailsOf(option),
        chosen: option.url === first,
      })),
      ...(foreign
        ? [{ value: foreign, title: foreign, details: ['The app suggests this host. It is not in your list.'] }]
        : []),
    ]);
    const go = button(
      'Sign in',
      () => {
        const [chosen] = picker.chosen();
        if (!chosen) return picker.element.querySelector('input')?.focus();
        go.disabled = true;
        onPick(chosen);
      },
      'main',
    );
    this.ask(
      quiet(own.length === 1 && !foreign ? 'You sign in at this host:' : 'Pick the host to sign in at.'),
      picker.element,
      actions(go, other),
    );
  }

  /**
   * The step before a host that is not in the person's list: its whole address, what it means, and a tick, so that no
   * run of clicks at one place gets through. Answers whether the person goes on.
   */
  newHost(host: string, canAdd: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      const sure = choices('checkbox', 'Before you go on', [
        { value: 'known', title: 'I know this address and who runs it' },
      ]);
      const go = (): void => {
        if (sure.chosen().length) return resolve(true);
        sure.element.querySelector('input')?.focus();
      };
      this.stage.show(
        canAdd ? 'Add a new host?' : 'This host is not in your list',
        node('p', host, 'address host'),
        canAdd
          ? caution(bold('It becomes one of your devices.'), ' It can act as you until you remove it.')
          : caution('Only your phone can add a host. This one learns who you are if you go on.'),
        paragraph('Did an app or a link bring you to this address? Then stop, unless you know it.'),
        sure.element,
        actions(
          button(canAdd ? 'Add this host' : 'Go on', go, 'danger'),
          button('Stop', () => resolve(false)),
        ),
      );
    });
  }

  /** The go-ahead with a field for the host's address. */
  private typed(onPick: (host: string) => void, suggested: string, text = '', error = ''): void {
    const where = field('Host address', { inputMode: 'url', value: suggested });
    where.input.placeholder = 'host.example';
    let gone = false;
    const go = (): void => {
      if (gone) return;
      if (!where.input.value.trim()) return where.input.focus();
      let host: string;
      try {
        host = hostUrl(where.input.value);
      } catch {
        return this.typed(onPick, where.input.value, text, 'That is not a host address. It looks like host.example.');
      }
      gone = true;
      onPick(host);
    };
    this.ask(...(text ? [caution(text)] : []), ...(error ? [problem(error)] : []), form('Sign in', go, where.label));
  }
}

const detailsOf = ({ address, onlyThere }: HostOption): string[] => [
  address,
  onlyThere ? 'Works only on the computer that runs it.' : '',
];
