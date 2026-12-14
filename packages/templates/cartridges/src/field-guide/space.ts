/**
 * The field guide's chrome: a naturalist's notebook header, the space's sections as tabs, and the
 * section below. Nothing in it is about posts — the sections are whatever the space has on.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

export const fieldGuideSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'field-guide',
  meta: {
    name: 'Field Guide',
    description: 'A naturalist group’s species and sightings',
    icon: 'binoculars',
    requires: {
      catalogs: { core: '^1' },
      contracts: { navigation: '^0.5', 'space-settings': '^0.5' },
      functions: { messages: '^0.1' },
    },
    // Its own words, in English and Welsh: the Levels group writes in both.
    language: 'en',
    messages: {
      en: { opening: 'Opening the field guide…' },
      cy: { opening: 'Yn agor y canllaw maes…' },
    },
  },
  type: 'Column',
  props: { bg: 'page', minHeight: '100%' },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'currentDataset' },
            then: {
              // The height of the window, with the header fixed and the section scrolling below it:
              // a section is then given a height, which a map has to have to fill the page.
              type: 'Column',
              props: { width: '100%', height: '100dvh' },
              children: [
                {
                  type: 'Row',
                  props: { px: '600', pt: '500', pb: '300', gap: '400', ay: 'center' },
                  children: [
                    {
                      type: 'Row',
                      props: { width: '48px', height: '48px', r: 'full', bg: 'accent', ax: 'center', ay: 'center' },
                      children: [
                        { type: 'we-icon', props: { name: 'leaf', weight: 'fill', color: 'on-accent', size: 'lg' } },
                      ],
                    },
                    {
                      type: 'Column',
                      props: { gap: '100' },
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'heading-lg', tag: 'h1' },
                          children: [{ $: 'spaceSettings.currentSpace.name' }],
                        },
                        {
                          type: 'we-text',
                          props: { color: 'text-muted' },
                          children: [{ $: 'spaceSettings.currentSpace.description' }],
                        },
                      ],
                    },
                  ],
                },
                {
                  type: 'Row',
                  props: { px: '600', gap: '200', pb: '300', borderBottom: '1px solid border' },
                  children: [
                    {
                      type: '$each',
                      props: { items: { $: 'navigation.viewNav' }, as: 'view' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: { $: "contains(navigation.currentPath, view.segment) ? 'soft' : 'ghost'" },
                            size: 'sm',
                            onClick: { $invoke: 'navigation.navigate', args: [{ $: 'view.path' }] },
                          },
                          children: [
                            { type: 'we-icon', props: { name: { $: 'view.icon' } } },
                            { type: 'we-text', children: [{ $: 'view.label' }] },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  type: 'Column',
                  props: { flex: '1', minHeight: '0', overflowY: 'auto', width: '100%' },
                  children: [{ type: '$routes' }],
                },
              ],
            },
            // While the space's records are still being found.
            else: {
              type: 'we-text',
              props: { color: 'text-muted', p: '600' },
              children: [{ $: "t({ key: 'opening' })" }],
            },
          },
        },
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
