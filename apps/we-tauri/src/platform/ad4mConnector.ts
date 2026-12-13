import { invoke } from '@tauri-apps/api/core';
import type { BackendConnector } from '@we/app-shell/shared';
import { createLocalAd4mConnector, readLocalAgent } from '@we/backend-ad4m';
import weSeed from '@we/seed-file';

import { tauriIdentityHost } from './identityHost';

const localConnection = async () => ({
  port: await invoke<number>('get_port'),
  token: await invoke<string>('request_credential'),
});

/** This computer's agent, for the app before a session. */
export const readAgent = () => readLocalAgent(localConnection);

/** Only the transport is this platform's own: connection details come from Rust commands. */
export const ad4mConnector: BackendConnector = createLocalAd4mConnector(localConnection, {
  linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
  custody: tauriIdentityHost,
});
