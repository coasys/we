import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { paragraph, Stage } from './look/parts';

/**
 * `/email/done`: the address that the phone's Coasys app takes over. This page shows only when no app did. The answer in
 * the fragment is for the app alone: it goes first, unread, and nothing keeps or shows it.
 */
declare const __ENDPOINTS__: { nativeApp: { name: string } };

window.history.replaceState(null, '', window.location.pathname);

const { name } = __ENDPOINTS__.nativeApp;
Stage.ofPage().show(
  `Open the ${name} app`,
  paragraph(`This phone did not go back to it by itself. Open it and check your email there once more.`),
);
