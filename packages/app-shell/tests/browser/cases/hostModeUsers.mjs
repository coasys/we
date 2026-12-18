import { hostModePage } from '../hostModeCase.mjs';

export const name = 'host mode: the Users page lists every hosted user';
export const scenario = 'host-mode:users';
export const widths = [390, 1280];
export const check = (api) =>
  hostModePage(api, {
    label: 'host-mode-users',
    expected: ['tenant@example.org', 'out-of-credits@example.org'],
    absent: [],
  });
