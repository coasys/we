import './look/tokens.css';
import './look/base.css';
import './site/site.css';

import { startChainDemo } from './site/chainDemo';
import { startDrawings } from './site/drawings';
import { startFilms } from './site/films';

const button = document.querySelector<HTMLButtonElement>('#change');
const list = document.querySelector<HTMLElement>('.ledger .strand');
const verdict = document.querySelector<HTMLElement>('.verdict');
if (button && list && verdict) void startChainDemo(button, list, verdict);
startDrawings();
startFilms();
