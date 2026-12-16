/**
 * One value kept under one key of a platform storage — the device's (`platform.storage`) or the
 * tab's (`platform.sessionStorage`).
 *
 * Every value a store kept there had the same three habits, each written out again: a read that
 * fails, or finds something it cannot make sense of (a value from an older build, something else
 * written under the same key), is not worth a broken boot, so it reads as nothing stored; a write
 * that the store refuses (full, disabled) costs the value on the next start and nothing else; and
 * nothing is held in the module, so two compositions in one process each keep their own over their
 * own storage. They live here, once.
 *
 * `decode` turns what is stored — or `null`, for nothing stored — into the value, and answers for
 * `null` too, which is what a read that fails falls back on. `encode` turns a value into the text
 * stored, or `null` to take the key away (a value with nothing in it worth keeping); it is
 * `JSON.stringify` unless the value is kept some other way.
 */
import type { PlatformStorage } from './platform/port';

export interface Persisted<T> {
  /** The stored value, or what `decode` makes of nothing stored when there is none or it cannot be read. */
  read: () => T;
  /**
   * Keep `value`. Writes nothing when the stored text is that already. Answers whether it is kept:
   * false when the storage refused it.
   */
  write: (value: T) => boolean;
  /** Take the key away. A storage that refuses keeps what it had. */
  forget: () => void;
}

export function createPersisted<T>(
  storage: PlatformStorage,
  key: string,
  decode: (stored: string | null) => T,
  encode: (value: T) => string | null = (value) => JSON.stringify(value),
): Persisted<T> {
  return {
    read: () => {
      try {
        return decode(storage.getItem(key));
      } catch {
        return decode(null);
      }
    },
    write: (value) => {
      try {
        const text = encode(value);
        if (storage.getItem(key) === text) return true;
        if (text === null) storage.removeItem(key);
        else storage.setItem(key, text);
        return true;
      } catch {
        return false;
      }
    },
    forget: () => {
      try {
        storage.removeItem(key);
      } catch {
        // Refused: what was stored stays, and is read back through the same `decode`.
      }
    },
  };
}

/** What JSON text holds, or `fallback` when there is no text or it is not JSON. */
export function parsedOr(stored: string | null, fallback: unknown): unknown {
  if (stored === null) return fallback;
  try {
    return JSON.parse(stored) as unknown;
  } catch {
    return fallback;
  }
}

/** A stored plain object, or an empty one for anything else: nothing stored, not JSON, a list, a number. */
export function storedRecord<V>(stored: string | null): Record<string, V> {
  const parsed = parsedOr(stored, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, V>) : {};
}
