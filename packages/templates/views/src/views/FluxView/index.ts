import type { TemplateSchema } from '@we/schema-shared';

import { channelList } from './ChannelList.ts';
import { conversationList } from './ConversationList.ts';

export const fluxView: TemplateSchema = {
  schemaVersion: 1,
  meta: {
    name: 'Flux',
    description: "A Flux community's own channels and conversations, read natively",
    icon: 'chat-circle',
    role: 'view',
    segment: 'flux',
    /*
      Portable: it reads a Flux community's records through `$query` and names no contract member,
      module or store of WE's, so it runs on any host. Declaring it is what lets the validator hold
      it there — a contract or a WE-only member added later is reported.
    */
    requires: { contracts: [] },
  },
  type: 'Column',
  props: { p: '600', gap: '600', bg: 'page' },
  children: [
    // Header
    {
      type: 'Row',
      props: { ay: 'center', gap: '400', pb: '200' },
      children: [
        { type: 'we-icon', props: { name: 'chat-circle-dots', size: 'lg' } },
        {
          type: 'Column',
          props: { gap: '100' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'heading-md' },
              children: ['Flux'],
            },
            {
              type: 'we-text',
              props: { variant: 'label' },
              children: ['Your community at a glance'],
            },
          ],
        },
      ],
    },

    // {
    //   type: 'we-button',
    //   props: { onClick: { $invoke: 'spaceStore.queryFluxChannels' } },
    //   children: ['Query flux channels'],
    // },

    // Recent Conversations section
    conversationList,

    // Channels + Messages section
    channelList,
  ],
};
