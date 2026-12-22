import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { runsHere } from './gate';
import { Stage } from './look/parts';
import { followRemoval, restoreOn } from './page';
import type { RestoreFor } from './screens/restore';

const stage = Stage.ofPage();
/** What the person came for, from a link on their own page: the words are asked for either way. */
const wants = ({ '#change': 'change', '#list': 'list' } as Record<string, RestoreFor>)[window.location.hash];
if (runsHere(stage)) {
  await followRemoval();
  void restoreOn(stage, undefined, wants);
}
