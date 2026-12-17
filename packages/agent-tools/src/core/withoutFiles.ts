/**
 * Settings and templates as a model should read them: a file written into them (a font, a picture) is
 * said to be there rather than spelled out. One theme's fonts are a hundred thousand characters, which
 * pushed out of the conversation everything the model needed to read.
 *
 * What is said cannot be mistaken for the file, so a change that hands it back is known for one that
 * leaves the file alone — see {@link namesKeptFile}.
 */
const KEPT = '(a file, kept as it is: ';
/** A `data:` URL this short is a swatch or a tiny pattern: worth reading, and cheap to. */
const SHORT = 400;

export function withoutFiles<T>(value: T): T {
  if (typeof value === 'string')
    return (
      value.length > SHORT
        ? value.replace(/data:([\w./+-]+)[^"')\s]{300,}/g, (file: string, type: string) => {
            return `${KEPT}${type}, ${Math.round(file.length / 1024)} KB)`;
          })
        : value
    ) as T;
  if (Array.isArray(value)) return value.map(withoutFiles) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, withoutFiles(entry)])) as T;
}

/** Whether a value handed back holds what was said in a file's place, and so says nothing new. */
export const namesKeptFile = (value: unknown): boolean => (JSON.stringify(value) ?? '').includes(KEPT);
