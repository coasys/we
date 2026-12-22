/** What this site knows of an app that may ask to connect. */
export interface RegisteredApp {
  /** The exact origin the app's page runs on. */
  origin: string;
  /** The name the person reads on the consent line; the page's own name never counts. */
  name: string;
}

/** The app at `origin`, or `undefined` when the site does not list it. */
export type Registry = (origin: string) => RegisteredApp | undefined;

/**
 * The registry of this build: the apps in `config/<env>.json` (`apps`, origin to name). It reads no
 * network: an origin is an app of this site only if its build lists it.
 */
export function staticRegistry(apps: Record<string, string>): Registry {
  const known = new Map(Object.entries(apps));
  return (origin) => {
    const name = known.get(origin);
    return name === undefined ? undefined : { origin, name };
  };
}
