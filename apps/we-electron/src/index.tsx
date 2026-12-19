/* @refresh reload */
/*
  The desktop app: the app before a session first (`BaseBoot`), then WE's app in the same window once a
  connection is chosen.

  The window opens before the executor is up, so the base app is what it draws while the executor
  starts, and what it draws if it does not: the identity (through the custody sidecar's window), the
  choice of where the session comes from, and the executor's failure with a way to try again. See
  "Before a session" in docs/architecture/apps-as-data.md.
*/
// Import global styles from app-shell
import '@we/app-shell/shared/index.scss';

import { bridgedExecutor, desktopBaseHost } from '@we/app-shell/shared';
import { BaseBoot } from '@we/app-shell/solid';
import { readCustody } from '@we/backend-ad4m';
import weSeed from '@we/seed-file';
import { render } from 'solid-js/web';

import { ad4mConnector, readAgent } from './platform/ad4mConnector';
import { electronPlatform } from './platform/electronPlatform';

/*
  Extra ICE servers for mesh calls (a TURN relay with its credential), from the build environment:
  VITE_ICE_SERVERS='[{"urls":["turn:host:3478"],"username":"u","credential":"c"}]'. The call module
  reads globalThis.__WE_ICE_SERVERS and keeps public STUN after them. Never committed.
*/
{
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (raw && raw.trim()) {
    try {
      const servers: unknown = JSON.parse(raw);
      if (Array.isArray(servers)) (globalThis as { __WE_ICE_SERVERS?: unknown }).__WE_ICE_SERVERS = servers;
    } catch {
      console.warn('[call] VITE_ICE_SERVERS is not JSON; mesh calls use public STUN only');
    }
  }
}

const root = document.getElementById('root');

if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  console.error('Root element not found. Did you forget to add it to your index.html?');
}

const bridge = window.electron;
const host = desktopBaseHost({
  custody: bridge?.custody,
  readCustody,
  readAgent,
  executor: bridge?.executor ? bridgedExecutor(bridge.executor) : undefined,
  local: ad4mConnector,
  servers: bridge?.servers,
});

render(() => <BaseBoot host={host} platform={electronPlatform} seed={weSeed} />, root!);
