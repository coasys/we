import { type Device, type Devices, devicesOf, type ListedKey, liveKeys, removeKey } from '../browsers';
import { shownAddress } from '../hosts';
import type { MasterVault } from '../masterVault';
import { type Listed, type PhoneRecord, RecordClosed, shownName } from '../record';
import type { StoreClient } from '../store';
import { linkTo, node } from '../ui';
import { hostUrl } from '../webSigner';
import { button, field, paragraph, problem, reasonOf, row, show } from './form';

export interface BrowsersPageDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  record: Pick<PhoneRecord, 'sync' | 'note' | 'noteLog' | 'ownKey'>;
}

const TITLE = 'Your devices';

/** The step that takes something away, in the window's danger colour. */
function dangerButton(text: string, onClick: () => void): HTMLButtonElement {
  const element = button(text, onClick);
  element.className = 'danger';
  return element;
}

const dated = (key: ListedKey): string =>
  key.addedAt ? `Added ${new Date(key.addedAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : '';

const nameOf = (device: Device): string => device.name ?? `${device.browser ? 'Browser' : 'Device'} ${device.id}`;

/**
 * `/browsers`, on the phone: the person's hosts and browsers by name, each with Remove. The key log says
 * which keys there are, the private record says what they are called. When the record cannot be read the
 * keys are listed without names, because Remove must always work.
 */
export async function runBrowsersPage(deps: BrowsersPageDeps): Promise<void> {
  const { root, vault, store, record } = deps;
  const sealed = await vault.load();
  if (!sealed) {
    show(root, 'No identity on this device', paragraph('Open this page on the phone that holds your identity.'));
    return;
  }

  const list = async (note?: string): Promise<void> => {
    show(root, TITLE, paragraph('Loading your list…', 'status'));
    // The list first: it may add this browser's own key, which the key log then shows.
    let listed: Listed | undefined;
    let trouble: HTMLElement[] = [];
    try {
      listed = await record.sync();
      if (!listed.recoverable) trouble = [unrecoverable()];
    } catch (failure) {
      trouble = noNames(failure);
    }
    let devices: Devices;
    try {
      devices = devicesOf(await liveKeys(store, sealed.scid), listed, await record.ownKey());
    } catch (failure) {
      show(root, TITLE, problem(reasonOf(failure)), row(button('Try again', () => void list(), true)));
      return;
    }
    const { hosts, browsers, others } = devices;
    show(
      root,
      TITLE,
      ...(note ? [paragraph(note, 'status')] : []),
      ...trouble,
      node('h2', 'Hosts'),
      hosts.length
        ? items(hosts)
        : paragraph(
            others.length ? 'No host has an address here yet.' : 'You have no host yet. Connect an app to add one.',
          ),
      node('h2', 'Browsers'),
      browsers.length ? items(browsers) : paragraph('No browser is linked.'),
      row(linkTo('Link a computer', '/d', true)),
      ...(others.length ? [node('h2', 'Others'), paragraph('Other hosts and apps of yours.'), items(others)] : []),
    );
  };

  const noNames = (failure: unknown): HTMLElement[] => {
    if (!(failure instanceof RecordClosed)) {
      return [
        problem('The names did not load. You can still remove a device.'),
        row(button('Try again', () => void list())),
      ];
    }
    return [
      problem('This phone cannot open the names in your list. Enter your recovery phrase once to open them.'),
      row(linkTo('Enter the phrase', '/restore')),
    ];
  };

  const unrecoverable = (): HTMLElement => {
    const element = paragraph(
      'If you lose this phone, your recovery phrase cannot open this list yet. Enter the phrase once to change that. ',
    );
    const link = node('a', 'Enter the phrase');
    link.href = '/restore';
    element.append(link);
    return element;
  };

  const items = (devices: Device[]): HTMLElement => {
    const element = node('ul', '', 'keys');
    for (const device of devices) {
      const item = node('li');
      const text = node('div');
      text.append(node('strong', nameOf(device)));
      if (device.url) text.append(node('small', shownAddress(device.url)));
      text.append(node('small', device.own ? 'This phone' : dated(device)));
      item.append(text);
      if (!device.own) item.append(actions(device));
      element.append(item);
    }
    return element;
  };

  const actions = (device: Device): HTMLElement => {
    const remove = button('Remove', () => confirm(device));
    remove.setAttribute('aria-label', `Remove ${nameOf(device)}`);
    if (!device.url && !device.needsAddress) return remove;
    const edit = button(device.url ? 'Change' : 'Add address', () => address(device));
    edit.setAttribute('aria-label', `${edit.textContent}: ${nameOf(device)}`);
    return row(edit, remove);
  };

  const address = (device: Device, error?: string, typed = { url: device.url, name: device.name }): void => {
    const where = field('Address', { inputMode: 'url' });
    where.input.value = typed.url ?? '';
    const called = field('Name');
    called.input.maxLength = 64;
    called.input.value = typed.name ?? '';
    const save = async (): Promise<void> => {
      const again = { url: where.input.value, name: called.input.value };
      let url: string;
      try {
        url = hostUrl(where.input.value);
      } catch {
        address(device, 'That is not a host address. It looks like host.example.', again);
        return;
      }
      show(root, 'Saving', paragraph('This takes a moment.'));
      const name = shownName(called.input.value) || new URL(url).host;
      try {
        await record.note(device.sign, { type: 'host', name, kind: device.kind ?? 'server', address: url });
      } catch (failure) {
        address(device, reasonOf(failure), again);
        return;
      }
      await list();
    };
    show(
      root,
      nameOf(device),
      paragraph('Your computers use this address to sign in. Enter it as you would in an app.'),
      ...(error ? [problem(error)] : []),
      where.label,
      called.label,
      row(
        button('Save', () => void save(), true),
        button('Back', () => void list()),
      ),
    );
  };

  const confirm = (device: Device): void =>
    show(
      root,
      `Remove ${nameOf(device)}?`,
      paragraph(
        device.browser
          ? 'It can no longer sign in as you. To use it again, link it again.'
          : 'This host or app stops working for you until you add it again.',
      ),
      row(
        dangerButton('Remove', () => void remove(device)),
        button('Keep', () => void list()),
      ),
    );

  const remove = async (device: Device): Promise<void> => {
    show(root, 'Removing', paragraph('This takes a moment.'));
    try {
      const events = await removeKey({ vault, store }, sealed.scid, device.id);
      // The key is gone at the store already. `list` seals the record again, without it.
      await record.noteLog(events).catch(() => undefined);
    } catch (failure) {
      show(
        root,
        'Could not remove it',
        problem(reasonOf(failure)),
        row(
          button('Try again', () => void remove(device), true),
          button('Back', () => void list()),
        ),
      );
      return;
    }
    await list(`${nameOf(device)} was removed.`);
  };

  await list();
}
