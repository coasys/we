import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { tellRemoved } from './erase';
import { holds } from './holder';
import { Stage } from './look/parts';
import { followRemoval, kept, record, store, words } from './page';
import { type AppEntry, nameOf } from './registry';
import { runMePage } from './screens/me';
import { resumeChange } from './screens/resume';

declare const __ENDPOINTS__: { apps: Record<string, AppEntry> };

// A page the browser kept from before (the Back button) may be older than what the person just did.
addEventListener('pageshow', (event) => event.persisted && location.reload());

// `/me#remove` leads straight to the removal, also from this page, and past a key change that cannot be finished.
const removing = window.location.hash === '#remove';
if (removing) history.replaceState(null, '', window.location.pathname);
window.addEventListener('hashchange', () => window.location.hash === '#remove' && window.location.reload());

if ((await holds({ master: kept.vault, linked: kept.linked })) === 'nothing') location.replace('/');
else {
  await followRemoval();
  const stage = Stage.ofPage();
  if (!removing) await resumeChange(stage, words);
  await runMePage({
    ...kept,
    stage,
    store,
    record,
    removing,
    // A page that came straight to the removal has not looked for an unfinished key change yet.
    onKeep: removing ? () => location.reload() : undefined,
    onRemoved: tellRemoved,
    apps: Object.fromEntries(Object.entries(__ENDPOINTS__.apps).map(([origin, entry]) => [origin, nameOf(entry)])),
  });
}
