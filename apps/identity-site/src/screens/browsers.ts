import { type ListedKey, listKeys, removeKey } from '../browsers';
import type { MasterVault } from '../masterVault';
import type { StoreClient } from '../store';
import { linkTo, node } from '../ui';
import { button, paragraph, problem, reasonOf, show } from './form';

export interface BrowsersPageDeps {
  root: HTMLElement;
  vault: MasterVault;
  store: StoreClient;
  storage?: Storage;
}

const dated = (key: ListedKey): string =>
  key.addedAt ? `Added ${new Date(key.addedAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : '';

/**
 * `/browsers`, on the phone: the keys of the identity, each with Remove. The key log does not say which key
 * is a browser's, so only the browsers this phone linked have a name; every other key is listed apart, with
 * a warning, because it can be a host's.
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
      show(
        root,
        'Linked browsers',
        problem(reasonOf(failure)),
        button('Try again', () => void list()),
      );
      return;
    }
    const browsers = keys.filter((key) => key.name !== undefined);
    const others = keys.filter((key) => key.name === undefined);
    show(
      root,
      'Linked browsers',
      ...(note ? [paragraph(note, 'status')] : []),
      ...(browsers.length ? [items(browsers)] : [paragraph('This phone has linked no browser.')]),
      linkTo('Link a computer', '/d'),
      ...(others.length
        ? [
            node('h2', 'Other keys'),
            paragraph('These can be hosts, apps, or browsers that you linked from another phone.'),
            items(others),
          ]
        : []),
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

  const nameOf = (key: ListedKey): string => key.name ?? `Key ${key.id}`;

  const confirm = (key: ListedKey): void =>
    show(
      root,
      `Remove ${nameOf(key)}?`,
      paragraph(
        key.name === undefined
          ? 'If this is a host or an app, it stops working for you until you add it again.'
          : 'It can no longer sign in as you. To use it again, link it again.',
      ),
      button('Remove', () => void remove(key)),
      button('Keep', () => void list()),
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
        button('Try again', () => void remove(key)),
        button('Back', () => void list()),
      );
      return;
    }
    await list(`${nameOf(key)} was removed.`);
  };

  await list();
}
