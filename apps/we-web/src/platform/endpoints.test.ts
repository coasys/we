import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { APP_ENDPOINTS, parseEndpoints } from './endpoints';

const config = (env: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'config', `${env}.json`), 'utf8'));

describe('the build endpoints', () => {
  it('has a valid file for each environment, and no environment shares an origin with another', () => {
    const production = parseEndpoints(config('production'));
    const staging = parseEndpoints(config('staging'));
    const development = parseEndpoints(config('development'));
    for (const key of Object.keys(production) as Array<keyof typeof production>) {
      expect(new Set([production[key], staging[key], development[key]]).size, key).toBe(3);
    }
    expect(production.appOrigin).toBe('https://coasys.app');
    expect(staging.appOrigin).toBe('https://staging.coasys.app');
    expect(development).toEqual({ appOrigin: 'https://dev.coasys.app', identityOrigin: 'https://dev.coasys.id' });
  });

  it('names only the app and the identity site: no platform API, no store', () => {
    for (const env of ['production', 'staging', 'development']) {
      expect(Object.keys(config(env)).sort(), env).toEqual(['appOrigin', 'identityOrigin']);
    }
  });

  // The site lives in coasys/identity-services (`apps/identity-site`), a private repository: the check runs
  // where `IDENTITY_SERVICES_DIR` names a checkout of it, and is skipped elsewhere.
  it.skipIf(!process.env.IDENTITY_SERVICES_DIR)(
    'lists each environment’s app origin in the identity site of that environment',
    () => {
      const site = (env: string) =>
        JSON.parse(
          readFileSync(
            join(process.env.IDENTITY_SERVICES_DIR as string, 'apps', 'identity-site', 'config', `${env}.json`),
            'utf8',
          ),
        );
      for (const env of ['production', 'staging', 'development']) {
        expect(site(env).authDomain, env).toBe(config(env).identityOrigin);
        expect(Object.keys(site(env).apps), env).toContain(config(env).appOrigin);
      }
    },
  );

  it('compiles in an environment of its own, staging when COASYS_ENV is unset', () => {
    expect(APP_ENDPOINTS).toEqual(config(process.env.COASYS_ENV ?? 'staging'));
  });

  it('refuses anything that is not a bare https origin, and names the field', () => {
    const good = config('production');
    for (const bad of ['http://coasys.id', 'https://coasys.id/path', 'coasys.id', 'https://coasys.id/', 7, undefined]) {
      expect(() => parseEndpoints({ ...good, identityOrigin: bad }), String(bad)).toThrow(/endpoints\.identityOrigin/);
    }
    expect(() => parseEndpoints(undefined)).toThrow(/endpoints\.appOrigin/);
  });

  it('takes an http origin only on this computer, for the live suite', () => {
    const good = config('production');
    for (const ok of ['http://localhost:3000', 'http://127.0.0.1:4400']) {
      expect(parseEndpoints({ ...good, identityOrigin: ok }).identityOrigin).toBe(ok);
    }
    for (const bad of ['http://coasys.id', 'http://localhost.evil.example', 'http://localhost:3000/x']) {
      expect(() => parseEndpoints({ ...good, identityOrigin: bad }), bad).toThrow(/endpoints\.identityOrigin/);
    }
  });
});
