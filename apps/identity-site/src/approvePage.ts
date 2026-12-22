import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { offersIdentityPages } from './device';
import { Stage } from './look/parts';
import { indexedDbMasterVault } from './masterVault';
import { createOn, followRemoval, record, restoreOn, store, words } from './page';
import { runApprovePage } from './screens/approve';
import { arrive } from './screens/arrive';
import { resumeChange } from './screens/resume';

const stage = Stage.ofPage();
// The phone's own camera opens the QR code here, with the device string in the fragment. It is taken out of
// the address first, so a reload or the history does not start the same link again.
const opened = window.location.hash.length > 1 ? window.location.href : undefined;
if (opened) history.replaceState(null, '', window.location.pathname);
// A second scan can open in this same tab, which only changes the fragment.
window.addEventListener('hashchange', () => {
  if (window.location.hash.length > 1) window.location.reload();
});
const vault = indexedDbMasterVault;
await resumeChange(stage, words);
if (!(await vault.load()) && offersIdentityPages()) {
  await arrive({
    stage,
    title: 'First you need an ID',
    text: 'There is none on this phone yet. After this you add the computer.',
    create: (goOn, onRestore) => void createOn(stage, goOn, onRestore),
    restore: (goOn) => void restoreOn(stage, goOn),
    back: 'Go on with the computer',
  });
}
await followRemoval();
void runApprovePage({ stage, vault, store, record, opened });
