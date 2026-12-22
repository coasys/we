import './look/tokens.css';
import './look/base.css';
import './site/site.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { holds } from './holder';
import { indexedDbMasterVault } from './masterVault';
import { startDrawings } from './site/drawings';
import { startFilms } from './site/films';
import { startLogDemo } from './site/logDemo';

// A page the browser kept from before (the Back button) may be the visitor's page from before `/create`.
addEventListener('pageshow', (event) => event.persisted && location.reload());

// The page stays blank until the browser has said whose it is (`site.css`), so nobody sees the wrong one.
const visits = (await holds({ master: indexedDbMasterVault, linked: indexedDbBrowserKeyVault })) === 'nothing';
document.documentElement.dataset.who = visits ? 'visitor' : 'own';
if (visits) {
  const example = document.querySelector<HTMLElement>('.example');
  if (example) startLogDemo(example);
  startDrawings();
  startFilms();
} else location.replace('/me');
