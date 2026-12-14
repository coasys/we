/**
 * A page not built yet: its title, what will be on it, and the records it will read — so the frame,
 * the routes and the sample can be judged before every page is drawn. Each view file replaces its
 * call to this with the page itself.
 */
import type { TemplateSchema } from '@we/schema-shared';

import { page, pageTitle, pencil } from '../ui.ts';

export interface PlannedPage {
  segment: string;
  name: string;
  description: string;
  icon: string;
  /** What goes on the page, a sentence each. */
  plan: string[];
}

export function placeholderView(p: PlannedPage): TemplateSchema & { id: string } {
  return {
    schemaVersion: 2,
    id: `arkhive-${p.segment}`,
    meta: {
      name: p.name,
      description: p.description,
      icon: p.icon,
      role: 'view',
      segment: p.segment,
      requires: { catalogs: { core: '^1' }, contracts: { navigation: '^0.5', 'view-state': '^0.3' } },
    },
    type: 'Column',
    props: { width: '100%' },
    children: [
      page([
        pageTitle([p.name]),
        pencil([p.description], { fontSize: '17px', maxWidth: '34rem' }),
        {
          type: 'Column',
          props: { gap: '200', p: '400', border: '2px dashed border-strong', maxWidth: '34rem' },
          children: p.plan.map((line) => pencil([line])),
        },
      ]),
    ],
  };
}
