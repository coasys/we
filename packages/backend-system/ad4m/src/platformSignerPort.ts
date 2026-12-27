/**
 * The `PlatformSignerPort` over this computer's own executor: `agent.signSessionStatement`.
 *
 * It is the statement an executor key login uses (`executorSigner`), with the platform's origin as
 * its audience. Only the operator on this machine may ask the executor to sign, so `agent` is the
 * executor's own client, with its admin credential.
 */
import type { PlatformSignerPort } from '@we/backend-shared';

import { executorSigner, type KeySigner } from './deviceKeySession';

export function createAd4mPlatformSignerPort(
  agent: Parameters<typeof executorSigner>[0],
  signer: KeySigner = executorSigner(agent),
): PlatformSignerPort {
  return {
    // A login statement proves every action: signup and delete ask the platform for their own challenge.
    sign: ({ executor, url, challenge }) => signer.signSession({ purpose: 'login', executor, url, challenge }),
  };
}
