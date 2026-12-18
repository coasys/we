import { hostModePage } from '../hostModeCase.mjs';

export const name = 'host mode: the Wallet page offers automatic payout where the node supports it';
export const scenario = 'host-mode:wallet';
export const widths = [390, 1280];
export const check = (api) =>
  hostModePage(api, {
    label: 'host-mode-wallet',
    expected: [
      'Pay out automatically',
      'uhCAkExampleOperatorPayoutWalletKey',
      'skips payouts under 5.00.',
      'tenant@example.org · 2026-12-14 19:05',
    ],
    absent: ['above .', 'T18:05:00'],
  });
