import { keyLogFile, verifyKeyLogFile } from '@coasys/identity-wasm';

import type { LogLine } from './look/strand';
import type { IconName } from './look/svg';
import type { LogPage } from './store';
import { ready } from './wasm';

/** One line of the key log, in words. */
export interface LogEntry extends LogLine {
  title: string;
  detail: string;
}

/** The fields this page reads of an event that the core has checked. */
interface LogEvent {
  op: 'incept' | 'add' | 'revoke' | 'unlink' | 'rotate';
  add?: { id: string; kind?: string }[];
  revoke?: string[];
  unlink?: string | string[];
}

/** What a device is called here. */
export type NameOf = (keyId: string, browser: boolean) => string;

const day = (unixSeconds?: number): string =>
  unixSeconds ? new Date(unixSeconds * 1000).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';

/** What a name says of a device, for its picture. */
export function pictureOf(name: string, browser: boolean): IconName {
  if (/phone|android|ios/i.test(name)) return 'phone';
  return browser ? 'laptop' : 'server';
}

/**
 * The key log in words. The log holds keys and no names; the names come from `nameOf` (the person's private
 * list), and a device that is gone from the list has none any more.
 */
export function entriesOf(events: unknown[], appendedAt: number[], nameOf: NameOf): LogEntry[] {
  const browsers = new Set<string>();
  const called = (id: string) => nameOf(id, browsers.has(id));
  const pictureFor = (ids: string[]) => (ids.length === 1 ? pictureOf(called(ids[0]), browsers.has(ids[0])) : 'server');
  const all = (ids: string[]) => (ids.length === 1 ? called(ids[0]) : `${ids.length} devices`);
  return (events as LogEvent[]).map((event, i) => {
    const date = day(appendedAt[i]);
    for (const { id, kind } of event.add ?? []) if (kind === 'browser') browsers.add(id);
    const added = (event.add ?? []).map(({ id }) => id);
    const unlinked = event.unlink === undefined ? [] : [event.unlink].flat();
    switch (event.op) {
      case 'incept':
        return { kind: 'start', adds: added[0], title: 'You created your ID', detail: date };
      case 'add':
        return { kind: 'add', adds: added[0], icon: pictureFor(added), title: `You added ${all(added)}`, detail: date };
      case 'rotate':
        return {
          kind: 'words',
          ends: unlinked,
          title: 'You changed your key',
          detail: ['with your 12 words', date].filter(Boolean).join(', '),
        };
      default: {
        const ends = event.op === 'revoke' ? (event.revoke ?? []) : unlinked;
        return { kind: 'remove', ends, icon: pictureFor(ends), title: `You removed ${all(ends)}`, detail: date };
      }
    }
  });
}

/** What a checked key log file says. */
export interface CheckedFile {
  /** How many lines of the log are in it. */
  lines: number;
  /** Unix seconds: the log up to then. */
  time: number;
  /** The store this page knows signed it. */
  storeTrusted: boolean;
}

/** Why a file is no key log of this person. */
const WRONG: Record<string, string> = {
  OtherIdentity: 'This file is the key log of another ID.',
  Truncated: 'This file is cut off. Save your key log again.',
  Malformed: 'This file is not a key log. Did you pick the right one?',
  NotAKeyLogFile: 'This file is not a key log. Did you pick the right one?',
  Version: 'This file is from a newer version of Coasys ID.',
};

/** The text to download: the store's own answers, checked against what this browser saw before (`marks`). */
export async function fileOf(scid: string, pages: LogPage[], marks: unknown): Promise<string> {
  await ready();
  return keyLogFile(scid, pages, marks);
}

/** Checks a saved file with every signature in it. It throws an `Error` for a person to read. */
export async function checkFile(text: string, scid: string, storeKey: string): Promise<CheckedFile> {
  await ready();
  try {
    return verifyKeyLogFile(text, scid, [storeKey]) as CheckedFile;
  } catch (failure) {
    const { reason = '' } = failure as { reason?: string };
    throw new Error(WRONG[reason] ?? 'This file was changed or damaged. Do not trust it. Save your key log again.');
  }
}

export const fileName = (scid: string): string => `coasys-key-log-${scid}.json`;
