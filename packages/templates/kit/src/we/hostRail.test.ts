/**
 * What `hostRailPages`/`hostRailFooter` light as the page you are on. The `*` route renders the
 * dashboard at any path no other host page claims, so a row's `active` expression is where the lie
 * would be: a trailing slash the router tolerates, or a path under a host page that is no host page.
 */
import { describe, expect, it } from 'vitest';

import { hostRailFooter, hostRailPages } from './hostRail.ts';

/** Every expression string anywhere in the node, since a fragment is a tree of them. */
function expressions(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const entry of value) expressions(entry, out);
    return out;
  }
  if (typeof value !== 'object' || value === null) return out;
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === '$' && typeof entry === 'string') out.push(entry);
    else expressions(entry, out);
  }
  return out;
}

const actives = (node: unknown): string[] => expressions(node).filter((e) => e.includes('shell.viewPath'));

describe('hostRail page markers', () => {
  it('lights a row on its page, the page with a trailing slash, and the page carrying a query', () => {
    /*
      The router still renders `/users/` and `/users?…` as the Users page — only `/users` lit the row
      before, so the dashboard's catch-all claimed a page its own sibling was drawing.
    */
    const all = actives(hostRailPages()).join(' ');
    expect(all).toContain("(shell.viewPath ?? '/') == '/users'");
    expect(all).toContain("(shell.viewPath ?? '/') == '/users/'");
    expect(all).toContain("startsWith((shell.viewPath ?? '/'), '/users?')");
  });

  it('does not light a row on a path under its page — no host page is there', () => {
    // `/users/extra` falls to the dashboard's `*` route. A prefix match would claim the row for a
    // page that is not being drawn; the only prefix allowed is the `?` of a query suffix.
    const all = actives(hostRailPages()).join(' ');
    expect(all).not.toContain("'/users/')");
    expect(all.match(/startsWith\(\(shell\.viewPath \?\? '\/'\), '\/users'\)/g) ?? []).toHaveLength(0);
  });

  it('claims the dashboard on the paths no other host page does, including their suffixes', () => {
    /*
      The dashboard's row is the catch-all: it must exclude each page's own alternates too, or a
      Users page at `/users/` would light both rows.
    */
    const node = hostRailPages();
    const dashboard = (node.children as { key: string; props?: Record<string, unknown> }[]).find(
      (c) => c.key === 'host-dashboard',
    );
    const active = expressions(dashboard).join(' ');
    expect(active).toContain("'/users/'");
    expect(active).toContain("'/stop'");
    for (const page of ['/users', '/prices', '/wallet', '/node', '/stop']) {
      expect(active).toContain(`'${page}/'`);
      expect(active).toContain(`'${page}?'`);
    }
  });

  it('lights Stop hosting on its own page, under the host view only', () => {
    const all = actives(hostRailFooter()).join(' ');
    expect(all).toContain("shell.activeView == 'host'");
    expect(all).toContain("(shell.viewPath ?? '/') == '/stop'");
    expect(all).toContain("(shell.viewPath ?? '/') == '/stop/'");
  });
});
