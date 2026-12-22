import { type ListedKey, listKeys, removeKey } from '../browsers';
import type { MasterVault } from '../masterVault';
import type { StoreClient } from '../store';
import { linkTo, node } from '../ui';
import { button, paragraph, problem, reasonOf, row, show } from './form';

export interface BrowsersPageDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  storage?: Storage;
}

/** The step that takes something away, in the window's danger colour. */
function dangerButton(text: string, onClick: () => void): HTMLButtonElement {
  const element = button(text, onClick);
  element.className = 'danger';
  return element;
}

const dated = (key: ListedKey): string =>
  key.addedAt ? `Added ${new Date(key.addedAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : '';

/**
 * `/browsers`, on the phone: the keys of the identity, each with Remove. The key log says which key
 * is a browser's but holds no name, so only the browsers this phone linked have one. Every other key is
 * listed apart, with a warning, because it is a host's or an app's.
 */
export async function runBrowsersPage(deps: BrowsersPageDeps): Promise<void> {
  const { root, vault, store } = deps;
  const sealed = await vault.load();
  if (!sealed) {
    show(root, 'No identity on this device', paragraph('Open this page on the phone that holds your identity.'));
    return;
  }

  const list = async (note?: string): Promise<void> => {
    let keys: ListedKey[];
    try {
      keys = await listKeys(store, sealed.scid, deps.storage);
    } catch (failure) {
      show(root, 'Linked browsers', problem(reasonOf(failure)), row(button('Try again', () => void list(), true)));
      return;
    }
    const browsers = keys.filter((key) => key.browser);
    const others = keys.filter((key) => !key.browser);
    show(
      root,
      'Linked browsers',
      ...(note ? [paragraph(note, 'status')] : []),
      ...(browsers.length ? [items(browsers)] : [paragraph('No browser is linked.')]),
      row(linkTo('Link a computer', '/d', true)),
      ...(others.length ? [node('h2', 'Other keys'), paragraph('These are your hosts and apps.'), items(others)] : []),
    );
  };

  const items = (keys: ListedKey[]): HTMLElement => {
    const element = node('ul', '', 'keys');
    for (const key of keys) {
      const item = node('li');
      const text = node('div');
      text.append(node('strong', nameOf(key)), node('small', dated(key)));
      const remove = button('Remove', () => confirm(key));
      remove.setAttribute('aria-label', `Remove ${nameOf(key)}`);
      item.append(text, remove);
      element.append(item);
    }
    return element;
  };

  const nameOf = (key: ListedKey): string => key.name ?? `${key.browser ? 'Browser' : 'Key'} ${key.id}`;

  const confirm = (key: ListedKey): void =>
    show(
      root,
      `Remove ${nameOf(key)}?`,
      paragraph(
        key.browser
          ? 'It can no longer sign in as you. To use it again, link it again.'
          : 'This host or app stops working for you until you add it again.',
      ),
      row(
        dangerButton('Remove', () => void remove(key)),
        button('Keep', () => void list()),
      ),
    );

  const remove = async (key: ListedKey): Promise<void> => {
    show(root, 'Removing', paragraph('This takes a moment.'));
    try {
      await removeKey({ vault, store }, sealed.scid, key.id);
    } catch (failure) {
      show(
        root,
        'Could not remove it',
        problem(reasonOf(failure)),
        row(
          button('Try again', () => void remove(key), true),
          button('Back', () => void list()),
        ),
      );
      return;
    }
    await list(`${nameOf(key)} was removed.`);
  };

  await list();
}
