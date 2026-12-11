import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { examplesBrowseRoute } from './examples/browse';
import { exampleDetailRoute } from './examples/detail';
import { sourceSwitch } from './examples/pieces';
import { marketplaceGate } from './MarketplaceGate';
import { appsRoute } from './routes/AppsRoute';
import { componentsRoute } from './routes/ComponentsRoute';
import { flowsRoute, kindsRoute, partsRoute, rulesRoute } from './routes/PartsRoute';
import { templatesRoute } from './routes/TemplatesRoute';
import { themesRoute } from './routes/ThemesRoute';
import { viewsRoute } from './routes/ViewsRoute';
import { SHELF_STATE } from './shelves';

const tabs = [
  { key: 'templates', label: 'Templates', path: '/templates' },
  { key: 'views', label: 'Views', path: '/views' },
  { key: 'themes', label: 'Themes', path: '/themes' },
  { key: 'parts', label: 'Parts', path: '/parts' },
  { key: 'apps', label: 'Apps', path: '/apps' },
  { key: 'kinds', label: 'Kinds', path: '/kinds' },
  { key: 'flows', label: 'Flows', path: '/flows' },
  { key: 'rules', label: 'Rules', path: '/rules' },
  { key: 'components', label: 'Components', path: '/components' },
];

const tabBar = {
  type: 'we-tabs',
  props: {
    selectedKey: { $: 'navigation.segments[0]' },
    gap: '300',
  },
  children: tabs.map((tab) => ({
    type: 'we-tab',
    props: {
      key: tab.key,
      label: tab.label,
      // The shelf goes with it: someone looking through their own things stays among them.
      onClick: { $invoke: 'navigation.navigate', args: [tab.path, { query: { shelf: { $: 'local.shelf' } } }] },
    },
  })),
};

const marketplaceHeader: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', ax: 'center', px: '500', pt: '900', borderBottom: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100', width: '100%', maxWidth: '1200px' },
      children: [
        {
          type: 'Row',
          props: { gap: '400', ay: 'center', mb: '300' },
          children: [
            { type: 'we-icon', props: { name: 'storefront', size: 'lg', gradient: 'accent' } },
            {
              type: 'we-text',
              props: { variant: 'heading-md' },
              children: ['Module Marketplace'],
            },
          ],
        },
        {
          type: 'we-text',
          props: { mb: '500' },
          children: [{ $: '`Browse and install community modules for your ${appearance.brand.name} spaces.`' }],
        },
        { type: 'Column', props: { mb: '400' }, children: [sourceSwitch(false)] },
        tabBar,
      ],
    },
  ],
};

const marketplaceBrowser = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%' },
  children: [
    // Header — the examples' pages draw their own.
    {
      type: '$if',
      props: { condition: { $: "navigation.segments[0] != 'examples'" }, then: marketplaceHeader },
    },

    // Route content
    { type: '$routes' },
  ],
};

export const marketplaceTemplate: TemplateSchema = {
  schemaVersion: 1,
  meta: { name: 'Module Marketplace', description: 'Browse and install community modules', icon: 'storefront' },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome' },
  $localState: SHELF_STATE,
  children: [
    {
      type: '$if',
      props: {
        // Their own things are theirs with or without a marketplace to share them in.
        // Examples ship with the app, and need no marketplace either.
        condition: {
          $: "datasetStore.marketplaceJoined || local.shelf == 'mine' || navigation.segments[0] == 'examples'",
        },
        then: marketplaceBrowser,
        else: {
          type: 'Column',
          props: { flex: '1', minHeight: '100%' },
          children: [
            marketplaceGate,
            {
              type: 'Row',
              props: { ax: 'center', pb: '700', gap: '200' },
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'shelf', value: 'mine' } },
                  children: [{ type: 'we-icon', props: { name: 'archive', slot: 'start' } }, 'See what you have kept'],
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    onClick: { $invoke: 'navigation.navigate', args: ['~/examples'] },
                  },
                  children: [{ type: 'we-icon', props: { name: 'sparkle', slot: 'start' } }, 'Browse the examples'],
                },
              ],
            },
          ],
        },
      },
    },
  ],
  routes: [
    { path: '/', redirect: '/templates' },
    { path: '/templates', ...templatesRoute },
    { path: '/views', ...viewsRoute },
    { path: '/themes', ...themesRoute },
    { path: '/parts', ...partsRoute },
    { path: '/apps', ...appsRoute },
    { path: '/kinds', ...kindsRoute },
    { path: '/flows', ...flowsRoute },
    { path: '/rules', ...rulesRoute },
    { path: '/components', ...componentsRoute },
    { path: '/examples', ...examplesBrowseRoute },
    { path: '/examples/composition', ...exampleDetailRoute },
  ],
};
