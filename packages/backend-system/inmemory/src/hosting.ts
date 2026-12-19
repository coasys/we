/**
 * The in-memory {@link HostingPort}: a device's listing in the hosting index, kept in this process.
 *
 * There is no index to call, so this plays the one the ad4m port reaches through the executor, with
 * the same states and the same moves between them: nothing listed, then `listed` once the operator
 * publishes, still `listed` (same id, new text) when they publish again, and `withdrawn` once they
 * withdraw. A withdrawn listing stays on the record, as the index keeps it; publishing again lists
 * it afresh under the same id. A listing call is refused while the index is
 * not enabled with an address, as the executor refuses it, and a disabled index shows no listing (the
 * device still remembers it). The operator is always known and always admitted: there is nobody to
 * refuse them.
 *
 * What the host runs — its AI models and their rates — is added by the backend to what the operator
 * typed, so it is added here from a fixed pair, never from the draft.
 */
import type {
  HostingIndexConfig,
  HostingPort,
  HostingStatusView,
  ListedModel,
  ListedRate,
  ListingText,
  OwnListingView,
} from '@we/backend-shared';

export interface InMemoryHostingOptions {
  /** The listing the device already has, as when it was listed in an earlier session. Absent, none. */
  listing?: OwnListingView;
}

/** What a listing says this device runs. Test names: nothing here is a real model or rate. */
const MODELS: readonly ListedModel[] = [{ name: 'test-llm', kind: 'llm' }];
const RATES: readonly ListedRate[] = [
  { description: 'link write', credits: 0 },
  { description: 'test-llm', credits: 0 },
];

/** What the executor answers to a listing call without a usable index config (`client_for`). */
function refusal(config: HostingIndexConfig): Error | null {
  if (!config.enabled) return new Error('the hosting index is off; call index.configure with a url and enabled: true');
  if (!config.url) return new Error('no hosting index URL is set');
  return null;
}

export function createInMemoryHostingPort(options: InMemoryHostingOptions = {}): HostingPort {
  let config: HostingIndexConfig = { url: '', enabled: false };
  let listing: OwnListingView | null = options.listing ? structuredClone(options.listing) : null;
  let minted = 0;
  const handlers = new Set<(listing: OwnListingView) => void>();

  const announce = () => {
    if (listing) for (const handler of [...handlers]) handler(structuredClone(listing));
  };

  return {
    status(): Promise<HostingStatusView> {
      // The index is called only with an address and switched on; without both it answers nothing, as
      // the executor's status does, and the device remembers what it last knew. A disabled index is
      // quiet; one that is on without an address says why it cannot be asked.
      const callable = config.enabled && !!config.url;
      return Promise.resolve({
        config: { ...config },
        hasOperator: true,
        allowed: callable ? true : null,
        listing: callable && listing ? structuredClone(listing) : null,
        remembered: listing ? structuredClone(listing) : null,
        indexError: config.enabled && !config.url ? refusal(config)!.message : null,
      });
    },
    configure(next) {
      config = { ...next };
      return Promise.resolve({ ...config });
    },
    publish(text: ListingText) {
      const refused = refusal(config);
      if (refused) return Promise.reject(refused);
      listing = {
        name: text.name,
        description: text.description,
        location: text.location,
        url: text.url,
        listingId: listing?.listingId ?? `inmemory-listing-${++minted}`,
        state: 'listed',
        reason: null,
        aiModels: MODELS.map((m) => ({ ...m })),
        rates: RATES.map((r) => ({ ...r })),
      };
      const published = structuredClone(listing);
      announce();
      return Promise.resolve(published);
    },
    withdraw() {
      const refused = refusal(config);
      if (refused) return Promise.reject(refused);
      // Nothing listed, nothing to take down: the index answers the same.
      if (listing && listing.state !== 'withdrawn') {
        listing = { ...listing, state: 'withdrawn', reason: null };
        announce();
      }
      return Promise.resolve();
    },
    onListingChanged(handler) {
      handlers.add(handler);
      return () => void handlers.delete(handler);
    },
  };
}
