import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { runsHere } from './gate';
import { Stage } from './look/parts';
import { createOn, followRemoval } from './page';

const stage = Stage.ofPage();
if (runsHere(stage)) {
  await followRemoval();
  void createOn(stage);
}
