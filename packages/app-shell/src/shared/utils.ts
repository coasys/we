export function asVoid<T extends unknown[]>(fn: (...args: T) => unknown): (...args: T) => void {
  // Wraps a function to ensure it returns void
  // Useful for SolidJS setters that expect a void return type
  return (...args: T) => {
    fn(...args);
    return;
  };
}

export function clone<T>(value: T): T {
  // Shallowly clones an object or array
  // Useful for ensuring reactivity in SolidJS setter by creating new references
  if (Array.isArray(value)) {
    // Clone each item in the array (shallow clone for objects)
    return (value as unknown[]).map((item) => (typeof item === 'object' && item !== null ? { ...item } : item)) as T;
  }
  if (typeof value === 'object' && value !== null) {
    return { ...value };
  }
  return value;
}

/**
 * Deep clone, via JSON round-trip.
 *
 * `structuredClone` was tried here and reverted, and the reason is worth stating rather than leaving
 * as a commented-out line: callers clone Solid stores, which are proxies, and `structuredClone`
 * throws `DataCloneError` on a proxy. The caller then aborts and the mutation silently does not
 * happen. See `@we/editor`'s copy, which reintroduced the same bug and produced exactly that symptom.
 */
export function deepClone<T>(val: T): T {
  // The text is this value's own JSON, so it parses back to the same shape.
  return JSON.parse(JSON.stringify(val)) as T;
}

export function deriveSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * Hold a subscription that may start after its owner has gone, and return the owner's release.
 *
 * A subscription that takes a round trip to start can resolve after the owner's cleanup ran. Its
 * stop function then arrives with nobody left to call it, and the subscription — with whatever it
 * keeps alive on the other end — runs for the life of the app. A stop that arrives after release
 * runs at once.
 */
export function holdSubscription(
  pending: Promise<() => void> | undefined,
  onError: (error: unknown) => void,
): () => void {
  let stop: (() => void) | undefined;
  let released = false;
  void pending
    ?.then((off) => {
      if (released) off();
      else stop = off;
    })
    .catch(onError);
  return () => {
    released = true;
    stop?.();
    stop = undefined;
  };
}
