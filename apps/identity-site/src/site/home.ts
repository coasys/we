import type { BrowserKeyVault } from '../browserKey';
import type { MasterVault } from '../masterVault';
import { linkTo, node } from '../ui';

/** Who the home page is for: a person whose identity is in this browser, or anybody else. */
export type Who = 'own' | 'visitor';

/** Where a browser keeps a key of an identity: the sealed master key, or its own key from a link. */
export interface Holders {
  master: Pick<MasterVault, 'load'>;
  linked: Pick<BrowserKeyVault, 'load'>;
}

/**
 * Shows the home page to a visitor, or a person's own page when this browser holds a key of their
 * identity: the sealed master key, or the key a linked browser has of its own. Both are in the page; `data-who` on the root says which one shows, and the page stays
 * blank until it is set (`site.css`). A browser that cannot answer (no storage) is a visitor's.
 */
export async function showHome(
  holders: Holders,
  apps: Record<string, string>,
  page: Document = document,
): Promise<Who> {
  const sealed = await holders.master.load().catch(() => undefined);
  const holder = sealed ?? (await holders.linked.load().catch(() => undefined));
  const who: Who = holder ? 'own' : 'visitor';
  for (const part of page.querySelectorAll<HTMLElement>('[data-for]')) part.hidden = part.dataset.for !== who;
  if (holder) {
    const did = page.getElementById('own-did');
    if (did) did.textContent = holder.scid;
    const links = Object.entries(apps).map(([origin, name], i) => {
      const link = node('a', `Open ${name}`, i ? 'btn' : 'btn main');
      link.href = origin;
      return link;
    });
    const steps = sealed
      ? [linkTo('Link a computer', '/d'), linkTo('Your devices', '/browsers')]
      : [linkTo('This computer', '/link')];
    for (const step of steps) step.className = 'btn';
    page.getElementById('own-apps')?.prepend(...links, ...steps);
    page.title = 'Your Coasys ID';
  }
  page.documentElement.dataset.who = who;
  return who;
}
