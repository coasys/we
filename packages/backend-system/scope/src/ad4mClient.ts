/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- the Ad4mClient is the host's, untyped here (no @coasys/ad4m dependency) */
/**
 * The scope backend over an `Ad4mClient` — the client the host already has (ad4m-connect on the
 * web, the desktop connector elsewhere). Nothing here connects: the client's agent, perspective,
 * neighbourhood, expression and language clients are handed to `adapter-ad4m`'s home and dataset
 * scopes, and the ports speak only to those scopes.
 *
 * The AD4M specifics the home needs and the signals do not carry live here, matching the AD4M
 * backend: which link-language template a shared space gets (`linkLanguageFor`, the same pick and
 * template values as `lifecycleAdapter.publish`) and the file language (installed before the first
 * upload, as `ensureFileStorageLanguage`).
 */
import { createAd4mHome, createAd4mScope } from '@ad4m-spec/adapter-ad4m';
import type { Scope } from '@ad4m-spec/core';
import type { BackendPortsContext } from '@we/backend-shared';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

import { createScopeBackendPorts, type ScopeBackendOptions } from './lifecycle';

const ROOM_PARAMS = ['UID', 'ROOM_ID'];
const OPTIONAL_TEMPLATE_PARAMS = ['description'];
const AD4M_LINK_SERVERS = ['https://link.ad4m.dev', 'https://link-staging.ad4m.dev'];

export interface ScopeAd4mOptions {
  /** The deployment's link server (the seed's `linkServerUrl`), first choice for a server template. */
  linkServerUrl?: string;
  /** Which kind of template a new shared space gets first. Default `server`, as the AD4M backend. */
  prefer?: 'server' | 'peer-to-peer';
  /** The language files are stored in. Default the file-storage language, as the AD4M backend;
   *  `literal` (built into every executor) where that language cannot be installed. */
  fileLanguage?: string;
}

/** The home + `scopeFor` over a client — what `createScopeBackendPorts` takes. */
export function scopeOptionsForAd4mClient(
  client: any,
  opts: ScopeAd4mOptions = {},
): ScopeBackendOptions & { did: () => Promise<string> } {
  const servers = [...new Set([opts.linkServerUrl, ...AD4M_LINK_SERVERS].filter((u): u is string => !!u))];

  async function linkLanguageFor(name: string, template?: string): Promise<string> {
    const metas = ((await client.runtime.knownLinkLanguageTemplates()) ?? []) as any[];
    const known = metas
      .map((m) => (typeof m === 'string' ? { address: m } : m))
      .filter((m) => typeof m?.address === 'string' && m.address)
      .map((m) => ({ address: m.address as string, params: (m.possibleTemplateParams ?? null) as string[] | null }));
    const room = crypto.randomUUID();
    const values: Record<string, string> = {
      uid: crypto.randomUUID(),
      name: `${name}-link-language`,
      ...Object.fromEntries(ROOM_PARAMS.map((p) => [p, room])),
      SERVER_URL: servers[0],
    };
    const fillable = (params: string[] | null) =>
      !params || params.every((p) => p in values || OPTIONAL_TEMPLATE_PARAMS.includes(p));
    const usable = known.filter((k) => fillable(k.params));
    const isServer = (k: { params: string[] | null }) => !!k.params?.includes('SERVER_URL');
    const preferServer = (opts.prefer ?? 'server') === 'server';
    usable.sort((a, b) => Number(isServer(b) === preferServer) - Number(isServer(a) === preferServer));
    const chosen = template ? known.find((k) => k.address === template) : usable[0];
    if (!chosen)
      throw new Error(template ? `${template} is not a known link language template` : 'no link language template');
    const data = chosen.params
      ? Object.fromEntries(chosen.params.filter((k) => k in values).map((k) => [k, values[k]]))
      : { uid: values.uid, name: values.name };
    const language = await client.languages.applyTemplateAndPublish(chosen.address, JSON.stringify(data));
    return language.address as string;
  }

  // The file language is not a bootstrap language: installed before the first PUT (one install).
  let installing: Promise<unknown> | undefined;
  const expressions = {
    async create(content: unknown, language: string) {
      if (language === FILE_STORAGE_LANGUAGE) {
        installing ??= client.languages.byAddress(FILE_STORAGE_LANGUAGE).catch((e: unknown) => {
          installing = undefined;
          throw e;
        });
        await installing;
      }
      return client.expression.create(content, language) as Promise<string>;
    },
    get: (url: string) => client.expression.get(url),
  };

  const home = createAd4mHome({
    agent: client.agent,
    perspectives: client.perspective,
    neighbourhoods: client.neighbourhood,
    expressions,
    linkLanguageFor,
  });

  let didP: Promise<string> | undefined;
  const did = () => (didP ??= client.agent.me().then((m: any) => m.did as string));
  const views = new Map<string, Scope>();

  return {
    home,
    did,
    fileLanguage: opts.fileLanguage ?? FILE_STORAGE_LANGUAGE,
    async scopeFor(address) {
      const all = (await client.perspective.all()) as any[];
      const p = all.find((x) => `ad4m://perspective/${x.uuid}` === address || x.sharedUrl === address);
      if (!p) return undefined;
      const held = views.get(p.uuid);
      if (held) return held;
      const scope = createAd4mScope({
        perspective: p,
        agent: await did(),
        address,
        expressions,
        // Signals ride the perspective's neighbourhood, resolved per call (a local perspective has none).
        neighbourhood: {
          sendSignalU: (...a: any[]) => p.getNeighbourhoodProxy().sendSignalU(...a),
          sendBroadcastU: (...a: any[]) => p.getNeighbourhoodProxy().sendBroadcastU(...a),
          addSignalHandler: (...a: any[]) => p.getNeighbourhoodProxy().addSignalHandler(...a),
          removeSignalHandler: (...a: any[]) => p.getNeighbourhoodProxy().removeSignalHandler(...a),
        },
      });
      views.set(p.uuid, scope);
      return scope;
    },
  };
}

/** The whole scope backend over a host's `Ad4mClient`. */
export function createScopeBackendPortsForAd4mClient(
  client: any,
  ctx: BackendPortsContext,
  opts: ScopeAd4mOptions = {},
) {
  return createScopeBackendPorts(ctx, scopeOptionsForAd4mClient(client, opts));
}
