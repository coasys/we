import type { BrowserKeyVault, LinkedKey } from '../browserKey';
import { forget, linkStatus } from '../browserKey';
import { type Device, type Devices, devicesOf, liveKeysOf, removeKey } from '../browsers';
import { LIST_WAIT_MS, shownAddress, within } from '../hosts';
import { checkFile, entriesOf, fileName, fileOf, type LogEntry, pictureOf } from '../keyLog';
import {
  actions,
  bold,
  button,
  caution,
  field,
  form,
  identity,
  items,
  linkTo,
  node,
  paragraph,
  problem,
  quiet,
  reasonOf,
  type Stage,
  status,
  why,
} from '../look/parts';
import { paintStrand } from '../look/strand';
import type { MasterVault } from '../masterVault';
import { type Listed, type PhoneRecord, readAsLinked, RecordClosed, type RecordVault, shownName } from '../record';
import type { StoreClient } from '../store';
import { hostUrl } from '../webSigner';
import { showUnlinked } from './link';

export interface MePageDeps {
  stage: Stage;
  vault: MasterVault;
  linked: BrowserKeyVault;
  state: RecordVault;
  store: StoreClient;
  record: Pick<PhoneRecord, 'sync' | 'note' | 'noteLog' | 'ownKey'>;
  /** The apps of this build, origin to name. */
  apps: Record<string, string>;
  /** Hands a file to the browser's downloads. */
  download?: (name: string, text: string) => void;
}

/** The lines of a long log that show before the person asks for the rest. */
const LINES = 8;

/** What the page knows after one look at the store. */
interface Seen {
  scid: string;
  /** This browser holds the master key; else it is a linked one, which only reads. */
  phone: boolean;
  devices: Devices;
  entries: LogEntry[];
  /** What the person must know about their list. */
  trouble: HTMLElement[];
}

const dated = (device: Device): string =>
  device.addedAt
    ? `Added ${new Date(device.addedAt * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
    : '';
const nameOf = (device: Device): string => device.name ?? `${device.browser ? 'A browser' : 'A device'} (${device.id})`;

/**
 * `/me`, a person's own page: what counts as them, by name, and their key log. On the phone, which holds the
 * master key, they add and remove devices here. A linked computer shows the same and changes nothing but its
 * own link. The key log says which keys there are, the private record says what they are called: when that
 * cannot be read the keys are listed without names, because Remove must always work.
 */
export async function runMePage(deps: MePageDeps): Promise<void> {
  const { stage, vault, store, record } = deps;
  let all = false;

  const look = async (note?: string): Promise<void> => {
    stage.wait('Your Coasys ID', 'Loading your devices…');
    try {
      const sealed = await vault.load();
      if (sealed) return show(await seenAsPhone(sealed.scid, sealed.index), note);
      const link = await linkStatus(deps.linked, store);
      if (link.state === 'linked') return show(await seenAsLinked(link.key), note);
      stage.show(
        'This computer no longer counts as you',
        paragraph('It was removed from your ID.'),
        actions(linkTo('Link it again', '/link', 'main')),
      );
    } catch (failure) {
      if (failure instanceof LockedOut) return lockedOut();
      stage.show('Your Coasys ID', problem(reasonOf(failure)), actions(button('Try again', () => look(), 'main')));
    }
  };

  const lockedOut = (): void =>
    stage.show(
      'This browser no longer holds your ID',
      paragraph(
        'Your key was changed with your 12 words somewhere else. The key in this browser counts for nothing now.',
      ),
      why(bold('Was that you?'), ' To use this browser again, bring your ID back with your 12 words.'),
      actions(linkTo('Bring my ID back', '/restore', 'main')),
    );

  // ---- What there is.

  const seenAsPhone = async (scid: string, index: number): Promise<Seen> => {
    let listed: Listed | undefined;
    let trouble: HTMLElement[] = [];
    try {
      // The list first: it may add this browser's own key, which the key log then shows.
      listed = await within(LIST_WAIT_MS, record.sync());
      if (!listed.recoverable) {
        trouble = [
          caution('If you lose this phone, your 12 words cannot open this list yet. Type them once to change that.'),
          actions(linkTo('Type my 12 words', '/restore#list')),
        ];
      }
    } catch (failure) {
      trouble =
        failure instanceof RecordClosed
          ? [
              problem('This phone cannot open the names in your list. Type your 12 words once to open them.'),
              actions(linkTo('Type my 12 words', '/restore#list')),
            ]
          : [
              problem('The names did not load. You can still remove a device.'),
              actions(button('Try again', () => look())),
            ];
    }
    const own = await record.ownKey();
    return seen(scid, true, listed, own, trouble, index);
  };

  const seenAsLinked = async (key: LinkedKey): Promise<Seen> => {
    let listed: Listed | undefined;
    let trouble: HTMLElement[] = [];
    try {
      listed = await within(LIST_WAIT_MS, readAsLinked({ state: deps.state, store }, key));
    } catch {
      trouble = [problem('The names did not load. Open coasys.id on your phone, then try again here.')];
    }
    return seen(key.scid, false, listed, key.signMultikey, trouble);
  };

  const seen = async (
    scid: string,
    phone: boolean,
    listed: Listed | undefined,
    ownSign: string | undefined,
    trouble: HTMLElement[],
    index?: number,
  ): Promise<Seen> => {
    const { events, appendedAt } = await store.datedEvents(scid);
    const { keys, masters } = await liveKeysOf(events, appendedAt);
    // Read by the core from the log: a page with an older key must not look as if it could change anything.
    if (index !== undefined && masters - 1 !== index) throw new LockedOut();
    const devices = devicesOf(keys, listed, ownSign);
    const names = new Map(
      [...devices.hosts, ...devices.browsers, ...devices.others].map((device) => [
        device.id,
        device.own ? (phone ? 'this phone' : 'this computer') : device.name,
      ]),
    );
    const entries = entriesOf(
      events,
      appendedAt,
      (id, browser) => names.get(id) ?? (browser ? 'a browser' : 'a device'),
    );
    return { scid, phone, devices, entries, trouble };
  };

  // ---- The page.

  const show = (now: Seen, note?: string): void => {
    const { phone, devices, entries, trouble } = now;
    const left = node('section');
    const every = [...devices.browsers.filter((d) => d.own), ...devices.hosts, ...devices.browsers, ...devices.others];
    const lines = [...new Set(every)].map((device) => ({
      icon: device.own
        ? phone
          ? ('phone' as const)
          : ('laptop' as const)
        : pictureOf(device.name ?? '', device.browser),
      title: device.own ? (phone ? 'This phone' : 'This computer') : nameOf(device),
      details: device.own
        ? [phone ? 'Holds your key' : 'Can sign in to apps']
        : [
            device.url ? shownAddress(device.url) : device.needsAddress ? 'Its address is missing' : '',
            device.browser ? 'Can sign in to apps' : '',
          ],
      onOpen: phone || device.own ? () => (device.own ? here(now) : open(device)) : undefined,
    }));
    // A phone that could not add its own entry yet still is the one that holds the key.
    if (phone && !every.some((device) => device.own)) {
      lines.unshift({ icon: 'phone', title: 'This phone', details: ['Holds your key'], onOpen: () => here(now) });
    }
    left.append(
      node('h2', 'These count as you'),
      items(...lines),
      phone
        ? actions(linkTo('Add a computer', '/d', 'main'))
        : why('To add or remove a device, use your phone. It holds your key.'),
      node('h2', 'Keep it safe'),
      items(
        phone
          ? {
              icon: 'paper',
              title: 'Your 12 words',
              details: ['On your paper. We can’t show them again.'],
              onOpen: paper,
            }
          : { icon: 'paper', title: 'Your 12 words', details: ['On your paper. Type them only on your phone.'] },
        {
          icon: 'save',
          title: 'Save my key log',
          details: ['Keep your own copy of the history of your ID.'],
          onOpen: () => save(now.scid),
        },
      ),
      actions(...Object.entries(deps.apps).map(([origin, name]) => linkTo(`Open ${name}`, origin))),
    );
    const right = node('section');
    const log = strand(entries);
    right.append(node('h2', 'Your key log'), log.element);
    right.append(actions(linkTo('How does the log work?', '/how-it-works', 'txt')));
    const columns = node('div', '', 'columns');
    columns.append(left, right);
    const said = note ? status(note) : undefined;
    stage.show('Your Coasys ID', identity(now.scid), ...(said ? [said] : []), ...trouble, columns);
    log.paint();
  };

  const strand = (entries: LogEntry[]) => {
    const element = node('div');
    const paint = (): void => {
      const from = all ? 0 : Math.max(0, entries.length - LINES);
      const shown = entries.slice(from);
      const list = node('ol', '', 'strand');
      list.reversed = true;
      list.append(
        ...[...shown].reverse().map(({ title, detail }) => {
          const line = node('div', '', 'line');
          line.append(node('strong', title), node('span', detail));
          const item = node('li');
          item.append(line);
          return item;
        }),
      );
      element.replaceChildren(list);
      if (from) {
        element.append(
          actions(
            button(
              `Show all ${entries.length} lines`,
              () => {
                all = true;
                paint();
              },
              'txt',
            ),
          ),
        );
      }
      const draw = () => paintStrand(list, shown, { newestFirst: true });
      draw();
      // The rings have another size on a narrow screen.
      const narrow = matchMedia('(width < 900px)');
      narrow.addEventListener('change', draw);
    };
    return { element, paint };
  };

  const here = (now: Seen): void => {
    if (now.phone) {
      stage.show(
        'This phone',
        paragraph('It holds the key that adds and removes your other devices.'),
        why(
          bold('Got a new phone?'),
          ' Open coasys.id there and choose “I already have one”. Your 12 words do the rest.',
        ),
        why(bold('Lost this one?'), ' Do the same on another phone, and say that it is lost. That locks this one out.'),
        actions(button('Back', () => look())),
      );
      return;
    }
    stage.show(
      'Unlink this computer?',
      paragraph('Its key is erased, and it cannot sign in as you any more.'),
      actions(
        button('Unlink it', () => unlink(), 'danger'),
        button('Keep it', () => look()),
      ),
    );
  };

  const unlink = async (): Promise<void> => {
    const key = await deps.linked.load();
    if (key) await forget(deps.linked, key.signMultikey);
    showUnlinked(stage, () => window.location.assign('/link'));
  };

  const paper = (): void =>
    stage.show(
      'Your 12 words',
      paragraph('They are on the paper you wrote. This phone does not keep them, so nobody can show them again.'),
      caution(
        bold('Can’t find the paper?'),
        ' Your ID still works on this phone. But if you lose the phone too, your ID is gone. You can’t get new words for the same ID yet.',
      ),
      why(
        bold('Does somebody else have your key?'),
        ' With your 12 words you can change it, and lock out every device that is not yours.',
      ),
      actions(
        button('Back', () => look()),
        linkTo('Change my key with my 12 words', '/restore#change', 'txt'),
      ),
    );

  // ---- One device.

  const open = (device: Device): void => {
    const host = !!device.url || device.needsAddress;
    stage.show(
      nameOf(device),
      quiet([device.url && shownAddress(device.url), dated(device)].filter(Boolean).join(' · ')),
      paragraph(
        device.browser
          ? 'If you remove it, it stops counting as you. To use it again, link it again.'
          : 'If you remove it, it stops counting as you, and what runs on it stops working for you until you add it again.',
      ),
      why('Apps on it can take several minutes to sign out. What is saved on it already is not erased.'),
      actions(
        button('Remove it', () => remove(device), 'danger'),
        ...(host ? [button(device.url ? 'Change its address' : 'Add its address', () => address(device))] : []),
        button('Keep it', () => look(), host ? 'txt' : 'plain'),
      ),
    );
  };

  const address = (device: Device, error?: string, typed = { url: device.url, name: device.name }): void => {
    const where = field('Address', { inputMode: 'url', value: typed.url });
    const called = field('Name', { value: typed.name });
    called.input.maxLength = 64;
    const save = async (): Promise<void> => {
      const again = { url: where.input.value, name: called.input.value };
      let url: string;
      try {
        url = hostUrl(where.input.value);
      } catch {
        return address(device, 'That is not a host address. It looks like host.example.', again);
      }
      stage.wait('Saving');
      const name = shownName(called.input.value) || new URL(url).host;
      try {
        await record.note(device.sign, { type: 'host', name, kind: device.kind ?? 'server', address: url });
      } catch (failure) {
        return address(device, reasonOf(failure), again);
      }
      await look();
    };
    stage.show(
      nameOf(device),
      paragraph('Your computers use this address to sign in. Enter it as you would in an app.'),
      ...(error ? [problem(error)] : []),
      form('Save', save, where.label, called.label),
      actions(button('Back', () => look(), 'txt')),
    );
  };

  const remove = async (device: Device): Promise<void> => {
    stage.wait('Removing');
    try {
      const sealed = await vault.load();
      if (!sealed) throw new Error('There is no key in this browser.');
      const events = await removeKey({ vault, store }, sealed.scid, device.id);
      // The key is gone at the store already. `look` seals the record again, without it.
      await record.noteLog(events).catch(() => undefined);
    } catch (failure) {
      stage.show(
        'Could not remove it',
        problem(reasonOf(failure)),
        actions(
          button('Try again', () => remove(device), 'main'),
          button('Back', () => look()),
        ),
      );
      return;
    }
    await look(`${nameOf(device)} no longer counts as you. The removal is a new line in your log.`);
  };

  // ---- The person's own copy of the log.

  const save = (scid: string, error?: string): void => {
    const write = async (): Promise<void> => {
      try {
        const kept = await deps.state.load();
        const { pages } = await store.datedEvents(scid);
        const text = await fileOf(scid, pages, kept?.scid === scid ? kept.marks : undefined);
        (deps.download ?? download)(fileName(scid), text);
      } catch (failure) {
        return save(scid, reasonOf(failure));
      }
      check(scid, quiet('Your browser saved the file.'));
    };
    stage.show(
      'Save my key log',
      paragraph(
        'This file proves the history of your ID up to today: every device you added or removed, with all signatures.',
      ),
      why(
        bold('Why keep it?'),
        ' To carry your identity through new releases of our infrastructure, above all the move to peer-to-peer.',
      ),
      paragraph(
        'It has no secret in it: no key, no words, no names. It cannot bring your ID back yet, so keep your 12 words too.',
      ),
      ...(error ? [problem(error)] : []),
      actions(
        button('Save the file', write, 'main'),
        button('Check a file I saved', () => check(scid), 'txt'),
        button('Back', () => look(), 'txt'),
      ),
    );
  };

  const check = (scid: string, result?: HTMLElement): void => {
    const file = field('Your saved file');
    const input = file.input as HTMLInputElement;
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const [picked] = input.files ?? [];
      if (picked) void read(picked);
    });
    const read = async (picked: File): Promise<void> => {
      try {
        const { lines, time, storeTrusted } = await checkFile(await picked.text(), scid, store.storeKey);
        const until = new Date(time * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
        check(
          scid,
          why(
            bold('This file is good.'),
            ` It has ${lines} ${lines === 1 ? 'line' : 'lines'} and proves your log up to ${until}.`,
            ...(storeTrusted ? [] : [' It was signed by a store that this page does not know.']),
          ),
        );
      } catch (failure) {
        check(scid, problem(reasonOf(failure)));
      }
    };
    stage.show(
      'Check your file',
      paragraph('Open the file from your downloads. This page checks every signature in it. The file goes nowhere.'),
      ...(result ? [result] : []),
      file.label,
      actions(
        button('Done', () => look(), 'main'),
        button('Save it again', () => save(scid), 'txt'),
      ),
    );
    if (result && !result.role) result.setAttribute('role', 'status');
  };

  await look();
}

/** The key in this browser is an older one: the identity's key was changed somewhere else. */
class LockedOut extends Error {}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = node('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
