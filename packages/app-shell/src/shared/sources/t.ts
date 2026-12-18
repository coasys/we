/**
 * `t({ key, args })`, from the `messages` catalog: a template's own words in the viewer's language.
 *
 * The reading is `translate` in `@we/schema-shared`, which the function-catalog vectors pin; this
 * lends it what only the host knows — the tables of the template the call is written in, put there
 * by the pass that draws its root, and the viewer's languages.
 */
import type { FunctionHost } from '@we/module-shared';
import { translate } from '@we/schema-shared';

export function t(options: unknown, host?: FunctionHost): string {
  return translate(options, host?.messages, host?.languages?.() ?? []);
}

/**
 * The viewer's languages as the environment reports them: the browser's (and Electron's) ordered
 * list. Read at each call, so a change of system language reads on the next draw.
 */
export function viewerLanguages(): readonly string[] {
  const nav = (globalThis as { navigator?: { languages?: readonly string[]; language?: string } }).navigator;
  return nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [];
}
