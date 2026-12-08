import type { TemplateSchema } from '@we/schema-shared';

import { marketplaceGate } from './MarketplaceGate';
import { appsRoute } from './routes/AppsRoute';
import { blocksRoute } from './routes/BlocksRoute';
import { componentsRoute } from './routes/ComponentsRoute';
import { templatesRoute } from './routes/TemplatesRoute';
import { themesRoute } from './routes/ThemesRoute';
import { viewsRoute } from './routes/ViewsRoute';

const tabs = [
  { key: 'templates', label: 'Templates', path: '/templates' },
  { key: 'views', label: 'Views', path: '/views' },
  { key: 'themes', label: 'Themes', path: '/themes' },
  { key: 'apps', label: 'Apps', path: '/apps' },
  { key: 'blocks', label: 'Blocks', path: '/blocks' },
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
      onClick: { $invoke: 'navigation.navigate', args: [tab.path] },
    },
  })),
};

const marketplaceBrowser = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%' },
  children: [
    // Header
    {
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
            tabBar,
          ],
        },
      ],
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
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'datasetStore.marketplaceJoined' },
        then: marketplaceBrowser,
        else: marketplaceGate,
      },
    },
  ],
  routes: [
    { path: '/', redirect: '/templates' },
    { path: '/templates', ...templatesRoute },
    { path: '/views', ...viewsRoute },
    { path: '/themes', ...themesRoute },
    { path: '/apps', ...appsRoute },
    { path: '/blocks', ...blocksRoute },
    { path: '/components', ...componentsRoute },
  ],
};
