import type { MasterVault } from '../masterVault';
import { node } from '../ui';

/** Who the home page is for: a person whose identity is in this browser, or anybody else. */
export type Who = 'own' | 'visitor';

/**
 * Shows the home page to a visitor, or a person's own page when this browser holds their sealed
 * master key. Both are in the page; `data-who` on the root says which one shows, and the page stays
 * blank until it is set (`site.css`). A browser that cannot answer (no storage) is a visitor's.
 */
export async function showHome(
  vault: Pick<MasterVault, 'load'>,
  apps: Record<string, string>,
  page: Document = document,
): Promise<Who> {
  const sealed = await vault.load().catch(() => undefined);
  const who: Who = sealed ? 'own' : 'visitor';
  for (const part of page.querySelectorAll<HTMLElement>('[data-for]')) part.hidden = part.dataset.for !== who;
  if (sealed) {
    const did = page.getElementById('own-did');
    if (did) did.textContent = sealed.scid;
    const links = Object.entries(apps).map(([origin, name], i) => {
      const link = node('a', `Open ${name}`, i ? 'btn' : 'btn main');
      link.href = origin;
      return link;
    });
    page.getElementById('own-apps')?.prepend(...links);
    page.title = 'Your Coasys ID';
  }
  page.documentElement.dataset.who = who;
  return who;
}
