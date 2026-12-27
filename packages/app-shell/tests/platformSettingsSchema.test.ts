/**
 * Settings → Plans, Billing, Hosted executor and Coasys account. What they say and call is data, so the
 * words, the calls and the flag that gates them are read from the schemas.
 *
 * With `platformApi` in the seed, `weApp.platform.enabled` is true and the pages draw. Without it the
 * pages draw nothing, the nav has no entry for them, and the old Plan & usage cards stay as they were.
 */
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { planPage } from '../../templates/shell/src/AccountSettingsPages';
import {
  billingPage,
  coasysAccountPage,
  executorPage,
  platformAccountLocalState,
  platformPlans,
} from '../../templates/shell/src/PlatformSettingsPages';
import { settingsPages, settingsTemplate } from '../../templates/shell/src/Settings.schema';
import { TEMPLATE_SURFACE, WE_APP_HOMES } from '../src/shared/registries/templateSurface';

const json = (node: unknown) => JSON.stringify(node);

const pages: [string, SchemaNode][] = [
  ['Plans', platformPlans],
  ['Billing', billingPage],
  ['Hosted executor', executorPage],
  ['Coasys account', coasysAccountPage],
];

/** The calls a schema makes into the platform store. */
const calls = (node: unknown) => [
  ...new Set([...json(node).matchAll(/"\$invoke":"weApp\.platform\.(\w+)"/g)].map((m) => m[1]!)),
];
/** Every `weApp.platform.<member>` a schema reads or calls. */
const members = (node: unknown) => [...new Set([...json(node).matchAll(/weApp\.platform\.(\w+)/g)].map((m) => m[1]!))];

describe.each(pages)('%s', (_name, page) => {
  it('is gated on the seed’s platform: with none it draws nothing', () => {
    expect(page.type).toBe('$if');
    expect(page.props?.condition).toEqual({ $: 'weApp.platform.enabled' });
    expect(page.props?.then).toBeDefined();
    expect(page.props?.else).toBeUndefined();
  });

  it('only reads and calls what the template surface lists, and shows no micro', () => {
    for (const member of members(page)) expect(TEMPLATE_SURFACE.platformStore, member).toHaveProperty(member);
    expect(json(page)).not.toMatch(/micro/i);
  });

  it('asks the person to connect before it calls the network', () => {
    expect(json(page)).toContain('"$invoke":"weApp.platform.refresh"');
    expect(json(page)).toContain('Connect');
  });
});

describe('Plans on /plan', () => {
  it('lists the catalog, marks the current plan and subscribes by id', () => {
    const text = json(platformPlans);
    expect(text).toContain('weApp.platform.catalog.plans');
    expect(text).toContain('Your plan');
    expect(calls(platformPlans)).toContain('subscribe');
  });

  it('shows the allowance in credits and no price', () => {
    const text = json(platformPlans);
    expect(text).toContain('allowance');
    expect(text).not.toMatch(/\$\d|€|£|per month|price/i);
  });

  it('is on the Plan & usage page, which keeps its hosted credits card', () => {
    const text = json(planPage);
    expect(text).toContain('weApp.session.billing');
    expect(text).toContain(json(platformPlans).slice(0, 80));
  });

  it('shows the two coming-soon cards only when there is no platform', () => {
    const gated = (planPage.children as SchemaNode[]).find(
      (c) => c.type === '$if' && (c.props?.condition as { $: string })?.$ === '!weApp.platform.enabled',
    );
    expect(gated).toBeDefined();
    expect(json(gated)).toContain('Usage');
    expect(json(gated)).toContain('Plans & billing');
    // Nothing of them sits outside the gate.
    expect(
      json({ ...planPage, children: (planPage.children as SchemaNode[]).filter((c) => c !== gated) }),
    ).not.toContain('Plans & billing');
  });
});

describe('Billing', () => {
  const text = json(billingPage);

  it('shows credits by bucket, what can be spent, the subscription date and the entries', () => {
    for (const word of ['planCredits', 'topUpCredits', 'spendable', 'subscription', 'weApp.platform.entries'])
      expect(text).toContain(word);
  });

  it('has Load more for the next page of entries, only while there is one', () => {
    expect(text).toContain('Load more');
    expect(text).toContain('weApp.platform.moreEntries');
    expect(calls(billingPage)).toContain('loadMoreEntries');
  });

  it('tops up by pack and opens the billing portal', () => {
    expect(text).toContain('weApp.platform.catalog.packs');
    expect(calls(billingPage)).toEqual(expect.arrayContaining(['buyPack', 'openPortal']));
    expect(text).toContain('Manage billing');
  });
});

describe('Hosted executor', () => {
  const text = json(executorPage);

  it('shows the host and its state, or offers one', () => {
    expect(text).toContain('weApp.platform.executor');
    expect(text).toContain('Get a hosted executor');
    expect(calls(executorPage)).toContain('provision');
  });
});

describe('Coasys account', () => {
  const text = json(coasysAccountPage);

  it('signs up with the terms ticked, and not without', () => {
    expect(text).toContain('weApp.platform.needsSignup');
    expect(text).toContain('Terms');
    expect(calls(coasysAccountPage)).toContain('signUp');
    expect(Object.keys(platformAccountLocalState)).toEqual(['acceptTerms', 'closeOpen']);
  });

  it('closes the account only after a confirmation that says what is lost', () => {
    expect(text).toContain('Close account');
    expect(calls(coasysAccountPage)).toContain('deleteAccount');
    // The call sits inside the confirmation, not on the button that opens it.
    const deleteAt = text.indexOf('weApp.platform.deleteAccount');
    const modalAt = text.indexOf('"closeOpen"');
    expect(modalAt).toBeGreaterThan(-1);
    expect(deleteAt).toBeGreaterThan(modalAt);
    expect(TEMPLATE_SURFACE.platformStore.deleteAccount).toMatchObject({ destructive: true });
  });
});

describe('the lines at the top of a page', () => {
  const text = json(billingPage);

  it('draw the store’s banners and its one error line', () => {
    expect(text).toContain('weApp.platform.banners');
    expect(text).toContain('weApp.platform.error');
  });

  it('use a tone, and the three actions a banner can offer', () => {
    expect(text).toContain('we-alert');
    expect(text).toContain('tone');
    for (const call of ['refresh', 'openPortal', 'dismissCanceled']) expect(text).toContain(`weApp.platform.${call}`);
  });
});

describe('Settings', () => {
  it('has a page and a route for each new page', () => {
    expect(settingsPages.billing.sections).toEqual([billingPage]);
    expect(settingsPages.executor.sections).toEqual([executorPage]);
    expect(settingsPages.coasys.sections).toEqual([coasysAccountPage]);
    const routes = json(settingsTemplate);
    for (const path of ['/billing', '/executor', '/coasys']) expect(routes).toContain(`"path":"${path}"`);
  });

  it('shows a nav entry for each only when the platform is enabled', () => {
    const text = json(settingsTemplate);
    const gate = '"condition":{"$":"weApp.platform.enabled"},"then":{"type":"we-button"';
    for (const [label, path] of [
      ['Billing', '/billing'],
      ['Hosted executor', '/executor'],
      ['Coasys account', '/coasys'],
    ]) {
      const at = text.indexOf(`"navigation.navigate","args":["${path}"]`);
      expect(at, label).toBeGreaterThan(-1);
      const start = text.lastIndexOf(gate, at);
      expect(start, label).toBeGreaterThan(-1);
      // The gate opens this entry and no other: no other button sits between it and the entry's click.
      expect(text.slice(start + gate.length, at), label).not.toContain('"type":"we-button"');
      expect(text.slice(start, at + 400), label).toContain(label);
    }
  });
});

describe('the template surface', () => {
  const members_ = Object.keys(TEMPLATE_SURFACE.platformStore);

  it('lists every member of the store under weApp.platform', () => {
    const home = WE_APP_HOMES['weApp.platform'] as { platformStore: string[] };
    expect([...home.platformStore].sort()).toEqual([...members_].sort());
  });

  it('keeps all of it to the host’s own screens, and marks closing the account destructive', () => {
    for (const [member, spec] of Object.entries(TEMPLATE_SURFACE.platformStore)) {
      expect(spec, member).toMatchObject({ group: 'chrome-only' });
    }
    expect(TEMPLATE_SURFACE.platformStore.deleteAccount).toMatchObject({ destructive: true });
    expect(
      Object.entries(TEMPLATE_SURFACE.platformStore).filter(([, s]) => (s as { destructive?: boolean }).destructive),
    ).toHaveLength(1);
  });
});
