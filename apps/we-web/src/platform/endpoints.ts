/**
 * Where this build of the web app sends people and requests: one object, chosen at build time by
 * `COASYS_ENV` (`production`; `staging` by default and for pull request previews; `development` for the dev deployment) from
 * `config/<env>.json`. The app's own origin is here too: the identity site lists it in its own build
 * (`apps/identity-site/config` in coasys/identity-services) and answers only that origin.
 */
export interface AppEndpoints {
  /** This app's origin: the one the identity site's list names for it. */
  appOrigin: string;
  /** The identity site: the popup that signs people in. */
  identityOrigin: string;
}

/** The id this app's sessions are kept under. */
export const APP_ID = 'coasys-app';

const FIELDS: Array<keyof AppEndpoints> = ['appOrigin', 'identityOrigin'];

/** The endpoints in `raw`, or an error naming the field that is not an https origin (a loopback one may be http: the live suite's local services). */
export function parseEndpoints(raw: unknown): AppEndpoints {
  const object = (raw ?? {}) as Record<string, unknown>;
  for (const field of FIELDS) {
    const value = object[field];
    const origin = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
    const loopback =
      origin?.protocol === 'http:' && (origin.hostname === 'localhost' || origin.hostname === '127.0.0.1');
    if (!origin || (origin.protocol !== 'https:' && !loopback) || origin.origin !== value) {
      throw new Error(`endpoints.${field} must be an https origin, got ${JSON.stringify(value)}`);
    }
  }
  return object as unknown as AppEndpoints;
}

/** This build's endpoints, compiled in from the config file `COASYS_ENV` names. */
export const APP_ENDPOINTS: AppEndpoints = parseEndpoints(__APP_ENDPOINTS__);
