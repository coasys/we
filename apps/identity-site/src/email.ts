import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { Captcha } from './captcha';
import { runEmailPage } from './emailPage';
import { readEmailRequest } from './emailRequest';
import { Stage } from './look/parts';
import { VouchClient } from './vouch';

// Not from `page.ts`: that opens this browser's vaults, and this page has no use for a key.
declare const __ENDPOINTS__: { identityServices: string; captchaPage: string; nativeApp: { name: string } };

const request = readEmailRequest(window.location.search, window.location.origin);
window.history.replaceState(null, '', window.location.pathname);

runEmailPage({
  stage: Stage.ofPage(),
  request,
  app: __ENDPOINTS__.nativeApp.name,
  vouch: new VouchClient(`${__ENDPOINTS__.identityServices}/api/vouch`),
  captcha: (did) => new Captcha(__ENDPOINTS__.captchaPage, did),
  go: (address) => window.location.replace(address),
});
