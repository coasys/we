/**
 * What a space made from Hollyhock starts with: somewhere to talk, ways to react, the answers an
 * invitation takes, and a few topics. No people, posts or events: those are the sample's, and a new
 * space's own are for its members to make.
 */
import type { SpaceStarter } from '@we/schema-shared';

const reaction = (slug: string, name: string, icon: string) => ({
  entity: 'SignalType',
  fields: { name, slug, icon, mode: 'toggle', aggregate: 'count', rangeMin: 0, rangeMax: 1 },
});
const channel = (title: string, description: string) => ({
  entity: 'CollectionBlock',
  in: '$root',
  fields: { kind: 'channel', mode: 'feed', title, description },
});
const answer = (slug: string, name: string, semantic: string, icon: string) => ({
  entity: 'InvolvementType',
  // An event here is a collection holding its `EventBlock`; WE's own calendar asks of the block.
  fields: { name, slug, semantic, reflexive: true, appliesTo: ['CollectionBlock', 'EventBlock'], icon },
});
const topic = (name: string, color: string) => ({ entity: 'Topic', fields: { name, color } });

export const hollyhockStarter: SpaceStarter = {
  id: 'hollyhock-starter',
  name: 'Hollyhock',
  description: 'A feed, a few channels to talk in, events people can say they are coming to, and emoji reactions.',
  icon: 'flower',
  settings: { defaultTemplateId: 'hollyhock', defaultThemeId: 'hollyhock-garden' },
  policy: 'community',
  records: [
    channel('general', 'News, and anything that does not fit elsewhere'),
    channel('introductions', 'Say hello and what brought you here'),
    channel('ideas', 'Things we could do together'),
    reaction('love', 'Love it', '❤️'),
    reaction('yes', 'Yes', '👍'),
    reaction('thanks', 'Thanks', '🙏'),
    reaction('laugh', 'Laugh', '😂'),
    reaction('hooray', 'Hooray', '🎉'),
    reaction('eyes', 'Looking', '👀'),
    reaction('praise', 'Well done', '🙌'),
    reaction('wave', 'Hello', '👋'),
    reaction('fire', 'Fire', '🔥'),
    reaction('hundred', 'Exactly', '💯'),
    reaction('sprout', 'Growing', '🌱'),
    reaction('heart', 'With care', '💚'),
    answer('going', 'Going', 'committed', 'check-circle'),
    answer('maybe', 'Maybe', 'interested', 'question'),
    answer('not-going', 'Can’t go', 'declined', 'x-circle'),
    {
      entity: 'RelationshipType',
      fields: { name: 'About', slug: 'about', inverseName: 'Talked about in', directed: true, icon: 'tag' },
    },
    topic('News', 'blue'),
    topic('Gathering', 'pink'),
    topic('Help wanted', 'orange'),
    {
      entity: 'Role',
      fields: {
        name: 'Moderator',
        slug: 'moderator',
        description: 'Looks after what members post, and removes what does not belong here.',
      },
    },
  ],
};
