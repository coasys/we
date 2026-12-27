/**
 * How the app the agent is in shows spaces.
 *
 * The policy belongs to the app, not to a setting: an app that came in a bundle saying "every space
 * ours" renders each space with that bundle's space template, and switching back to WE's own app puts
 * every space back to its own — nothing to undo, because nothing was written. One saying "ours by
 * default" does the same only for a space that names no template of its own: a space started from some
 * other template keeps it there. A space template the agent pinned for one space still wins either
 * way; this replaces only "follow the space".
 */
export interface AppDisplaySource {
  app?: { id: string };
  display?: { spaces: 'ours' | 'theirs' | 'default'; template?: string };
}

/** The app's space template, and whether it shows every space or only those with none of their own. */
export interface AppSpacePolicy {
  template: string;
  every: boolean;
}

/** How this app shows spaces with a template of its own, or undefined when spaces keep their own. */
export function appSpacePolicy(appId: string, sources: readonly AppDisplaySource[]): AppSpacePolicy | undefined {
  const display = sources.find((source) => source.app?.id === appId)?.display;
  if (!display?.template || display.spaces === 'theirs') return undefined;
  return { template: display.template, every: display.spaces === 'ours' };
}

/** The template a space opens with when the agent follows it: the app's where its policy reaches the space. */
export function followedTemplateId(
  spaceDefault: string | undefined,
  policy: AppSpacePolicy | undefined,
): string | undefined {
  if (!policy) return spaceDefault;
  return policy.every ? policy.template : (spaceDefault ?? policy.template);
}
