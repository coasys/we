/**
 * What the host draws inside a template's space routes when an address names no section the space
 * has: the "no sections" page and the "isn't part of this space" page, which `TemplateProvider`
 * hands `expandViewRoutes`, and the expression each section's route is gated on.
 *
 * Here rather than inside `TemplateProvider` so the schema CLI can measure them with the rest of
 * what the host builds (`schemas/hostBuilt.ts`). They are evaluated against the template's own bag,
 * so every member they name must be in it: `spaceStore.enabledViewIds` was once taken out as host
 * wiring because no template names it, and every section page said the space had none.
 */
import type { SchemaNode } from '@we/schema-shared';

/** The ids of the sections this space has, as the gate on each section's route reads them. */
export const ENABLED_SECTIONS = 'spaceStore.enabledViewIds';

/**
 * What a section's route renders when the space does not have that section.
 *
 * Two situations reach this, and only one of them lasts. If the space still has *other* sections,
 * the section guard in `TemplateProvider` has already moved you and this is at most a frame — so it
 * draws nothing, rather than flashing a message about a state that is over before it can be read.
 * If the space has no sections at all there is nowhere to move to, and that is the case worth
 * explaining: it is not that one page is missing, it is that nobody has put anything in this space
 * yet.
 *
 * The button leads to where that is fixed. Offered to everyone rather than gated on
 * `canAdministerSpace`, for the reason the About pencil is: the page it opens shows the space's
 * configuration either way, and a control that vanishes for most members makes "where do I even
 * look" depend on who is asking.
 *
 * Host-supplied rather than written inside `expandViewRoutes`, which has no business inventing UI
 * text no template could restyle.
 */
export const noSectionsNode: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${ENABLED_SECTIONS})` },
    // Other sections exist and the redirect is already on its way — say nothing.
    else: {
      type: 'Column',
      props: { flex: '1', height: '100%', ax: 'center', ay: 'center', gap: '400', p: '600', bg: 'page' },
      children: [
        { type: 'we-icon', props: { name: 'squares-four', size: 'xl', color: 'text-faint' } },
        {
          type: 'we-text',
          props: { variant: 'heading-md', color: 'text', textAlign: 'center' },
          children: ["This space doesn't have any sections"],
        },
        {
          type: 'we-text',
          props: { variant: 'body', color: 'text-muted', textAlign: 'center', maxWidth: 'var(--we-layout-xs)' },
          children: [
            'Sections are the pages a space is made of — posts, a calendar, a map. Turn some on to give this space something to show.',
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            // The dataset id, never the route segment: for a shared space the segment is the
            // neighbourhood CID, and the settings page keys off the dataset id.
            onClick: {
              $invoke: 'shell.openView',
              args: ['settings', { $: "'/spaces/space?id=' + datasetStore.currentDataset.id" }],
            },
          },
          children: [
            { type: 'we-icon', props: { name: 'gear' } },
            { type: 'we-text', children: ['Choose sections'] },
          ],
        },
      ],
    },
  },
};

/**
 * What an address deeper in a space draws when it names nothing the space has — a page of another
 * template, or a mistyped one. It used to be the host's not-found, and before that a redirect to
 * the first section, which threw away a link into the space's own template while that template
 * was still arriving. It says what happened and offers the way in, rather than deciding for them.
 */
export const notHereNode: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(navigation.viewNav)' },
    then: {
      type: 'Column',
      props: { flex: '1', height: '100%', ax: 'center', ay: 'center', gap: '400', p: '600', bg: 'page' },
      children: [
        { type: 'we-icon', props: { name: 'signpost', size: 'xl', color: 'text-faint' } },
        {
          type: 'we-text',
          props: { variant: 'heading-md', color: 'text', textAlign: 'center' },
          children: ["This page isn't part of this space"],
        },
        {
          type: 'we-text',
          props: { variant: 'body', color: 'text-muted', textAlign: 'center', maxWidth: 'var(--we-layout-xs)' },
          children: ['The link may be to a page another template has, or one that has moved.'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            onClick: { $invoke: 'navigation.navigate', args: [{ $: 'first(navigation.viewNav).path' }] },
          },
          children: [{ $: '`Go to ${first(navigation.viewNav).label}`' }],
        },
      ],
    },
    else: noSectionsNode,
  },
};
