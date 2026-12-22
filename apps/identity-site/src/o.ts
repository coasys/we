import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { actions, linkTo, paragraph, Stage } from './look/parts';

/**
 * `/o`: an offer link. The page hands its fragment to the Coasys app through `coasys://link` and
 * shows, posts and stores nothing of it. An offer is in the fragment only, which no server gets; a query is dropped.
 */
export const appLink = (hash: string): string => `coasys://link${hash}`;

if (typeof document !== 'undefined' && document.getElementById('app')) {
  location.replace(appLink(location.hash));
  Stage.ofPage().show(
    'Opening the Coasys app',
    paragraph('Nothing happened? This link needs the Coasys app on this device.'),
    actions(linkTo('My ID', '/me')),
  );
}
