import type { InlineConfig } from 'vite';

/** The Vite config of the app's error page, with the app's name written into it. */
export function errorPageConfig(options: { outDir: string; appName: string }): InlineConfig;
