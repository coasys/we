import './look/tokens.css';
import './look/base.css';
import './site/site.css';
import './site/how.css';

import { startChainDemo } from './site/chainDemo';

const button = document.querySelector<HTMLButtonElement>('#change');
const list = document.querySelector<HTMLElement>('.chain');
const verdict = document.querySelector<HTMLElement>('.verdict');
if (button && list && verdict) void startChainDemo(button, list, verdict);
