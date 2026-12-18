import { hostModePage } from '../hostModeCase.mjs';

export const name = 'host mode: the Prices page shows the rate editor';
export const scenario = 'host-mode:prices';
export const widths = [390, 1280];
export const check = (api) => hostModePage(api, { label: 'host-mode-prices', expected: ['Local LLM'], absent: [] });
