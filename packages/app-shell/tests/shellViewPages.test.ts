/**
 * A bundle's pages open where the host's own views do: by the id each lands under, and — for the
 * brand's About page — wherever the host offers "About".
 */
import { profileTemplate, weProfileTemplate } from '@shared/schemas';
import { resolveShellView } from '@solid/layouts/shellViews';
import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

const about = { id: 'coasys--about', type: 'Column', meta: { name: 'About', role: 'page' } } as TemplateSchema;
const page = (id: string) => (id === about.id ? about : undefined);

describe('a bundle’s pages', () => {
  it('open by the id they landed under', () => {
    expect(resolveShellView('coasys--about', { page })?.()?.schema).toBe(about);
  });

  it('stand in for the host’s About when the brand names one', () => {
    expect(resolveShellView('about', { page, aboutPage: 'coasys--about' })?.()?.schema).toBe(about);
  });

  it('leave the host’s views alone otherwise', () => {
    const landing = resolveShellView('about', { page })?.()?.schema;
    expect(landing).toBeDefined();
    expect(landing).not.toBe(about);
    expect(resolveShellView('settings', { page, aboutPage: 'coasys--about' })?.()?.schema).not.toBe(about);
    expect(resolveShellView('coasys--missing', { page })).toBeNull();
  });

  // The app in use opens its own pages by the bare ids it gave them (`specs`), so a bare id reaches a
  // bundle page too. A host view's id must not: a page the app named `settings` would otherwise take
  // the host's Settings from every caller.
  it('never take a host view by a bare id', () => {
    const named = (id: string) => ({ id, type: 'Column', meta: { name: id, role: 'page' } }) as TemplateSchema;
    const bare = (id: string) => named(`mine--${id}`);
    for (const host of ['settings', 'profile', 'marketplace', 'about']) {
      expect(resolveShellView(host, { page: bare })?.()?.page, host).toBeUndefined();
    }
    expect(resolveShellView('specs', { page: bare })?.()?.schema.id).toBe('mine--specs');
  });

  // WE redrew its profile page; an app keeps the one it has always opened.
  it('open WE’s own profile only where no app bundle is in use', () => {
    expect(resolveShellView('profile', { ownApp: true })?.()?.schema).toBe(weProfileTemplate);
    expect(resolveShellView('profile', {})?.()?.schema).toBe(profileTemplate);
  });
});
