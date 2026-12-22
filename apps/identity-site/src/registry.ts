/** What this site knows of an app that may ask to connect. */
export interface RegisteredApp {
  /** The exact origin the app's page runs on. */
  origin: string;
  /** The name the person reads on the consent line; the page's own name never counts. */
  name: string;
  /** Where an answer may go when the app has no popup: whole addresses, the first one by default. */
  callbacks: string[];
}

/** An app in `config/<env>.json`: its name, and the paths an answer may go to. A name alone means the start page. */
export type AppEntry = string | { name: string; callbacks: string[] };

/** The app at `origin`, or `undefined` when the site does not list it. */
export type Registry = (origin: string) => RegisteredApp | undefined;

export const nameOf = (entry: AppEntry): string => (typeof entry === 'string' ? entry : entry.name);

/**
 * The registry of this build: the apps in `config/<env>.json` (`apps`, by origin). It reads no
 * network: an origin is an app of this site only if its build lists it.
 */
export function staticRegistry(apps: Record<string, AppEntry>): Registry {
  const known = new Map(Object.entries(apps));
  return (origin) => {
    const entry = known.get(origin);
    if (entry === undefined) return undefined;
    const paths = typeof entry === 'string' ? ['/'] : entry.callbacks;
    return { origin, name: nameOf(entry), callbacks: paths.map((path) => new URL(path, origin).href) };
  };
}
