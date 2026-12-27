import type { Plugin } from 'vite';

import type { Host } from './index';

export function contentSecurityPolicy(options: {
  host: Exclude<Host, 'electron'>;
  seedFile: string;
  authDomains?: readonly string[];
}): Plugin;
export function rewriteKnockoutGlobalEval(): Plugin;
