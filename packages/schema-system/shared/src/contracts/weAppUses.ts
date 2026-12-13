import { isExpressionToken, parseExpression, referencedPaths } from '@we/expressions';

import { WE_APP_NAMESPACES, WE_APP_ROOT } from './weApp';

/** One member of WE's own app contracts a template names, and how often it names it. */
export interface WeAppUse {
  /** `weApp.<area>.<member>`: only the first three segments of the path written. */
  member: string;
  count: number;
}

/**
 * Every member of WE's app contracts (`weApp.<area>.<member>`) a schema names, read in an
 * expression, called through `$invoke` or given as a query's dataset: counted, most used first.
 *
 * These are the uses that tie a template to WE. An install says how far a template leans on WE by
 * them, and the schema CLI measures them over everything WE ships, so a member no template names can
 * be found and removed. A reference that does not parse names nothing; the expression check reports
 * it.
 *
 * `seen`, when given, is shared across calls: an object already walked is not walked again. That is
 * how a measurement over many schemas counts a fragment two of them embed once, where it is written.
 */
export function weAppUses(schema: unknown, options: { seen?: WeakSet<object> } = {}): WeAppUse[] {
  const { seen } = options;
  const counts = new Map<string, number>();
  const note = (path: string) => {
    const [root, area, member] = path.split('.');
    if (root !== WE_APP_ROOT || !member || !WE_APP_NAMESPACES.has(`${root}.${area}`)) return;
    const key = `${root}.${area}.${member}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };

  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (seen) {
      if (seen.has(value)) return;
      seen.add(value);
    }
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    const node = value as Record<string, unknown>;
    if (typeof node.$invoke === 'string') note(node.$invoke);
    if (isExpressionToken(node)) {
      try {
        for (const { root, path } of referencedPaths(parseExpression(node.$))) {
          if (path.length > 1) note([root, ...path].join('.'));
        }
      } catch {
        // A syntax error is reported by the expression check.
      }
    }
    if (typeof node.entity === 'string' && typeof node.dataset === 'string') note(node.dataset);
    for (const entry of Object.values(node)) walk(entry);
  };
  walk(schema);

  return [...counts]
    .map(([member, count]) => ({ member, count }))
    .sort((a, b) => b.count - a.count || a.member.localeCompare(b.member));
}
