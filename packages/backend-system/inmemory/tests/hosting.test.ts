/**
 * The in-memory hosting port moves a listing through the same states the index does, and
 * `createInMemoryBackendPorts` offers it only when asked.
 */
import type { ListingText, OwnListingView } from '@we/backend-shared';
import { describe, expect, it, vi } from 'vitest';

import { createInMemoryHostingPort } from '../src/hosting';
import { createInMemoryBackendPorts } from '../src/lifecycle';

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

  it('lists the device on publish, with the models and rates the host adds', async () => {
    const port = createInMemoryHostingPort();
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
    const port = createInMemoryHostingPort();
    const first = await port.publish(text);
    const second = await port.publish({ ...text, name: 'Garden Host 2' });
    expect(second.listingId).toBe(first.listingId);
    expect(second.name).toBe('Garden Host 2');
    expect(second.state).toBe('listed');
  });

  it('withdraws a listing, keeps it on the record, and lists it again under the same id', async () => {
    const port = createInMemoryHostingPort();
    const first = await port.publish(text);
    await port.withdraw();
    expect((await port.status()).listing).toMatchObject({ listingId: first.listingId, state: 'withdrawn' });
    expect((await port.publish(text)).state).toBe('listed');
    expect((await port.status()).listing?.listingId).toBe(first.listingId);
  });

  it('answers a withdrawal with nothing listed without inventing a listing', async () => {
    const port = createInMemoryHostingPort();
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
    const port = createInMemoryHostingPort();
    const states: string[] = [];
    const stop = port.onListingChanged((l) => states.push(l.state));
    await port.publish(text);
    await port.withdraw();
    stop();
    await port.publish(text);
    expect(states).toEqual(['listed', 'withdrawn']);
  });

  it('hands out copies, so a caller cannot change the listing it holds', async () => {
    const port = createInMemoryHostingPort();
    const listing = await port.publish(text);
    listing.name = 'Changed';
    expect((await port.status()).listing?.name).toBe('Garden Host');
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
    const port = createInMemoryHostingPort({ listing: earlier });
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
    expect((await ports.hosting?.status())?.listing?.listingId).toBe('l1');
  });
});
