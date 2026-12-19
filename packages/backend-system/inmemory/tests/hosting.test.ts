/**
 * The in-memory hosting port moves a listing through the same states the index does, and
 * `createInMemoryBackendPorts` offers it only when asked.
 */
import type { ListingText, OwnListingView } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { createInMemoryHostingPort } from '../src/hosting';
import { createInMemoryBackendPorts } from '../src/lifecycle';

const INDEX = { url: 'https://index.example.org/v1/index', enabled: true };

/** A port whose index is configured, as the executor needs before it lists or withdraws. */
async function enabledPort(options?: Parameters<typeof createInMemoryHostingPort>[0]) {
  const port = createInMemoryHostingPort(options);
  await port.configure(INDEX);
  return port;
}

const text: ListingText = {
  name: 'Garden Host',
  description: 'A test host.',
  location: 'Test Town',
  url: 'https://garden.example.org',
};

describe('in-memory hosting port', () => {
  it('starts with nothing listed, an operator, and the index off', async () => {
    const status = await createInMemoryHostingPort().status();
    expect(status).toEqual({
      config: { url: '', enabled: false },
      hasOperator: true,
      allowed: null,
      listing: null,
      remembered: null,
      indexError: null,
    });
  });

  it('confirms no listing, and says why, when the index is on without an address', async () => {
    const port = await enabledPort();
    const listing = await port.publish(text);
    await port.configure({ url: '', enabled: true });
    const status = await port.status();
    expect(status.listing).toBeNull();
    expect(status.allowed).toBeNull();
    expect(status.remembered).toEqual(listing);
    expect(status.indexError).toBe('no hosting index URL is set');
  });

  it('lists the device on publish, with the models and rates the host adds', async () => {
    const port = await enabledPort();
    const listing = await port.publish(text);
    expect(listing).toMatchObject({ ...text, state: 'listed', reason: null });
    expect(listing.listingId).not.toBe('');
    expect(listing.aiModels.length).toBeGreaterThan(0);
    expect(listing.rates.length).toBeGreaterThan(0);
    const status = await port.status();
    expect(status.listing).toEqual(listing);
    expect(status.remembered).toEqual(listing);
  });

  it('updates the same listing when published again', async () => {
    const port = await enabledPort();
    const first = await port.publish(text);
    const second = await port.publish({ ...text, name: 'Garden Host 2' });
    expect(second.listingId).toBe(first.listingId);
    expect(second.name).toBe('Garden Host 2');
    expect(second.state).toBe('listed');
  });

  it('withdraws a listing, keeps it on the record, and lists it again under the same id', async () => {
    const port = await enabledPort();
    const first = await port.publish(text);
    await port.withdraw();
    expect((await port.status()).listing).toMatchObject({ listingId: first.listingId, state: 'withdrawn' });
    expect((await port.publish(text)).state).toBe('listed');
    expect((await port.status()).listing?.listingId).toBe(first.listingId);
  });

  it('answers a withdrawal with nothing listed without inventing a listing', async () => {
    const port = await enabledPort();
    const seen = vi.fn();
    port.onListingChanged(seen);
    await port.withdraw();
    expect((await port.status()).listing).toBeNull();
    expect(seen).not.toHaveBeenCalled();
  });

  it('keeps the config it was given and turns the index on', async () => {
    const port = createInMemoryHostingPort();
    expect(await port.configure({ url: 'https://index.example.org/v1/index', enabled: true })).toEqual({
      url: 'https://index.example.org/v1/index',
      enabled: true,
    });
    const status = await port.status();
    expect(status.config.enabled).toBe(true);
    expect(status.allowed).toBe(true);
  });

  it('tells a listener each state change until it stops', async () => {
    const port = await enabledPort();
    const states: string[] = [];
    const stop = port.onListingChanged((l) => states.push(l.state));
    await port.publish(text);
    await port.withdraw();
    stop();
    await port.publish(text);
    expect(states).toEqual(['listed', 'withdrawn']);
  });

  it('hands out copies, so a caller cannot change the listing it holds', async () => {
    const port = await enabledPort();
    const listing = await port.publish(text);
    listing.name = 'Changed';
    expect((await port.status()).listing?.name).toBe('Garden Host');
  });

  it('refuses to publish or withdraw while the index is off, as the executor does, and changes nothing', async () => {
    const port = createInMemoryHostingPort();
    await expect(port.publish(text)).rejects.toThrow(/index is off/);
    await expect(port.withdraw()).rejects.toThrow(/index is off/);
    expect((await port.status()).remembered).toBeNull();
    await port.configure({ url: '', enabled: true });
    await expect(port.publish(text)).rejects.toThrow(/no hosting index URL/);
  });

  it('shows no listing while the index is off, and remembers the one it had', async () => {
    const earlier: OwnListingView = {
      ...text,
      listingId: 'earlier',
      state: 'listed',
      reason: null,
      aiModels: [],
      rates: [],
    };
    const port = createInMemoryHostingPort({ listing: earlier });
    expect(await port.status()).toMatchObject({ listing: null, remembered: earlier });
    await port.configure(INDEX);
    expect(await port.status()).toMatchObject({ listing: earlier, remembered: earlier });
    await port.configure({ ...INDEX, enabled: false });
    expect(await port.status()).toMatchObject({ listing: null, remembered: earlier });
    await expect(port.withdraw()).rejects.toThrow(/index is off/);
    expect((await port.status()).remembered?.state).toBe('listed');
  });

  it('can start with a listing from an earlier session', async () => {
    const earlier: OwnListingView = {
      ...text,
      listingId: 'earlier',
      state: 'listed',
      reason: null,
      aiModels: [],
      rates: [],
    };
    const port = await enabledPort({ listing: earlier });
    expect((await port.status()).listing).toEqual(earlier);
    expect((await port.publish(text)).listingId).toBe('earlier');
  });
});

describe('createInMemoryBackendPorts hosting option', () => {
  const ctx = { selfId: () => 'did:test:me' } as never;

  it('omits the hosting port unless asked', () => {
    expect(createInMemoryBackendPorts(ctx).hosting).toBeUndefined();
  });

  it('builds it for `hosting: true`', async () => {
    const ports = createInMemoryBackendPorts(ctx, { hosting: true });
    expect((await ports.hosting?.status())?.listing).toBeNull();
  });

  it('builds it with a listing already there', async () => {
    const listing: OwnListingView = {
      ...text,
      listingId: 'l1',
      state: 'listed',
      reason: null,
      aiModels: [],
      rates: [],
    };
    const ports = createInMemoryBackendPorts(ctx, { hosting: { listing } });
    // Remembered while the index is off, shown once it is on.
    expect((await ports.hosting?.status())?.remembered?.listingId).toBe('l1');
    await ports.hosting?.configure(INDEX);
    expect((await ports.hosting?.status())?.listing?.listingId).toBe('l1');
  });
});
