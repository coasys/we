import { signedStatement, statementBytes } from '@coasys/identity-wasm';

import { type BrowserKeyVault, type LinkedKey, linkStatus, sign } from './browserKey';
import { NeedsLink, type WebSigner } from './frame';
import { hostUrl } from './hostUrl';
import type { MasterVault } from './masterVault';
import { Refused } from './request';
import { type ExecutorFactory, renewStatement, type SignedStatement, type Statement } from './session';
import type { StoreClient } from './store';
import { isNotKnown, signInAt } from './webSigner';

export interface BrowserSignerDeps {
  vault: BrowserKeyVault;
  store: StoreClient;
  executor: ExecutorFactory;
}

/** Why a browser has no link to sign with. */
export const ENDED = {
  none: 'There is no ID in this browser.',
  removed: 'This browser was removed from your ID. Link it again.',
};

/**
 * The `WebSigner` of a browser that was linked from the phone: its own device key signs the same
 * `client: web` statement the master key would (`statementBytes` gives no bytes for a native one). The key
 * log is read before every signature, so a removed browser stops here and not only at the host.
 *
 * It cannot add a host: that takes the master key, so a host that does not know the person sends them to
 * the phone.
 */
export function browserSigner(deps: BrowserSignerDeps): WebSigner {
  async function linkedOrThrow(): Promise<LinkedKey> {
    const status = await linkStatus(deps.vault, deps.store);
    if (status.state !== 'linked') throw new NeedsLink(ENDED[status.state]);
    return status.key;
  }
  const signWith =
    (key: LinkedKey) =>
    async (statement: Statement): Promise<SignedStatement> =>
      signedStatement(statement, await sign(key, statementBytes(statement))) as SignedStatement;

  return {
    async login(ask) {
      const key = await linkedOrThrow();
      try {
        return await signInAt(
          deps.executor,
          hostUrl(ask.host),
          { scid: key.scid, key: key.signMultikey },
          ask,
          signWith(key),
        );
      } catch (failure) {
        if (!isNotKnown(failure)) throw failure;
        throw new Refused(
          'host-unknown',
          'This host does not know you yet. Sign in to it once on your phone, then try again here.',
        );
      }
    },
    async renew(ask) {
      const key = await linkedOrThrow();
      return signWith(key)(
        renewStatement(
          { scid: key.scid, key: key.signMultikey },
          hostUrl(ask.executor),
          ask.challenge,
          ask.origin,
          ask.grantId,
          ask.nowSeconds,
        ),
      );
    },
  };
}

/** The signer of this page: the master key where this browser holds it, else the linked browser's own key. */
export function pageSigner(masterVault: Pick<MasterVault, 'load'>, master: WebSigner, browser: WebSigner): WebSigner {
  const pick = async () => ((await masterVault.load()) ? master : browser);
  return {
    login: async (ask) => (await pick()).login(ask),
    renew: async (ask) => (await pick()).renew(ask),
  };
}
