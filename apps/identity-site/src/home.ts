import './look/tokens.css';
import './look/base.css';
import './site/site.css';
import './site/home.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { holds } from './holder';
import { indexedDbMasterVault } from './masterVault';
import { startLanding } from './site/landing';

// A page the browser kept from before (the Back button) may be the visitor's page from before `/create`.
addEventListener('pageshow', (event) => event.persisted && location.reload());

// The page stays blank until the browser has said whose it is (`home.css`), so nobody sees the wrong one.
const visits = (await holds({ master: indexedDbMasterVault, linked: indexedDbBrowserKeyVault })) === 'nothing';
document.documentElement.dataset.who = visits ? 'visitor' : 'own';
if (visits) startLanding();
else location.replace('/me');
