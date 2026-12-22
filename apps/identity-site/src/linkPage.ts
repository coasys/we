import './look/tokens.css';
import './look/base.css';
import './look/flow.css';

import { Stage } from './look/parts';
import { followRemoval, linkOn } from './page';

await followRemoval();
void linkOn(Stage.ofPage());
