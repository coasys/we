import { hostModePage } from '../hostModeCase.mjs';

export const name = 'host mode: the Wallet page leaves payout out where the node does not offer it';
export const scenario = 'host-mode:wallet-no-payout';
export const widths = [390, 1280];
export const check = (api) =>
  hostModePage(api, { label: 'host-mode-wallet-no-payout', expected: [], absent: ['Pay out automatically'] });
