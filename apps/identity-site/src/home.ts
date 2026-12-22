import './look/tokens.css';
import './look/base.css';
import './site/site.css';

import { indexedDbMasterVault } from './masterVault';
import { startDrawings } from './site/drawings';
import { startFilms } from './site/films';
import { showHome } from './site/home';
import { startLogDemo } from './site/logDemo';

declare const __ENDPOINTS__: { apps: Record<string, string> };

// A page the browser kept from before (the Back button) may be the visitor's page from before `/create`.
addEventListener('pageshow', (event) => event.persisted && location.reload());

if ((await showHome(indexedDbMasterVault, __ENDPOINTS__.apps)) === 'visitor') {
  const example = document.querySelector<HTMLElement>('.example');
  if (example) startLogDemo(example);
  startDrawings();
  startFilms();
}
