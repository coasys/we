import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { actions, linkTo, paragraph, Stage } from './look/parts';

/**
 * `/o`: an offer link. The page hands the whole link to the Coasys app through `coasys://link` and
 * shows, posts and stores nothing of it.
 */
export function appLink(search: string, hash: string): string {
  return `coasys://link${search}${hash}`;
}

if (typeof document !== 'undefined' && document.getElementById('app')) {
  location.replace(appLink(location.search, location.hash));
  Stage.ofPage().show(
    'Opening the Coasys app',
    paragraph('Nothing happened? This link needs the Coasys app on this device.'),
    actions(linkTo('My ID', '/me')),
  );
}
