/**
 * Settings for a person on a host: the balance and "Add credits" at any time, and "Change host".
 * What they say is data, so the words and the calls are read from the schemas.
 */
import { changeHostAction, creditsGate, hostCredits } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

import { TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';

const json = (node: unknown) => JSON.stringify(node);

describe('Settings → Plan & usage, on a hosted session', () => {
  it('reads the live billing, which a device-key session has too, not the account kept at sign-in', () => {
    expect(json(hostCredits)).toContain('weApp.session.billing');
    expect(json(hostCredits)).not.toContain('hostAccount');
  });

  it('shows the balance, says free access is free, and offers Add credits only where the host charges', () => {
    const text = json(hostCredits);
    expect(text).toContain('Credits');
    expect(text).toContain('Free on this host');
    expect(text).toContain('"children":["Add credits"]');
    expect(text).toContain('!weApp.session.billing.free');
  });

  it('opens the gate’s own screen, and holds no wallet or amount of its own', () => {
    const text = json(hostCredits);
    expect(text).toContain('"$invoke":"weApp.session.addCredits"');
    expect(text).not.toMatch(/topUp|wallet|Amount/i);
    // The one top-up is the gate's.
    expect(json(creditsGate)).toContain('"$invoke":"weApp.chrome.topUp"');
  });
});

describe('Settings → Change host', () => {
  it('is there on any hosted session, and asks first', () => {
    const text = json(changeHostAction);
    expect(text).toContain('"condition":{"$":"weApp.session.hosted"}');
    expect(text).toContain('Change host?');
    expect(text).toContain('Your spaces stay on this host.');
    expect(text).toContain('"$invoke":"weApp.session.changeHost"');
  });

  it('only calls what the template surface offers an app', () => {
    for (const name of ['hosted', 'billing', 'addCredits', 'changeHost'] as const) {
      expect(TEMPLATE_SURFACE.sessionStore[name]).toMatchObject({ group: 'session' });
    }
  });
});
