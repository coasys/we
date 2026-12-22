import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { indexedDbBrowserKeyVault } from './browserKey';
import { holds } from './holder';
import { Stage } from './look/parts';
import { indexedDbMasterVault } from './masterVault';
import { record, store, words } from './page';
import { indexedDbRecordVault } from './record';
import { runMePage } from './screens/me';
import { resumeChange } from './screens/resume';

declare const __ENDPOINTS__: { apps: Record<string, string> };

// A page the browser kept from before (the Back button) may be older than what the person just did.
addEventListener('pageshow', (event) => event.persisted && location.reload());

const linked = indexedDbBrowserKeyVault;
if ((await holds({ master: indexedDbMasterVault, linked })) === 'nothing') location.replace('/');
else {
  const stage = Stage.ofPage();
  await resumeChange(stage, words);
  await runMePage({
    stage,
    vault: indexedDbMasterVault,
    linked,
    state: indexedDbRecordVault,
    store,
    record,
    apps: __ENDPOINTS__.apps,
  });
}
