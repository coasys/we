/**
 * The examples this deployment offers, as their cards need them; each whole is in
 * `seedExampleData.generated.ts`, imported when the Examples shelf first opens.
 *
 * GENERATED FILE — do not edit. Rewritten by `pnpm --filter @we/app-shell generate-bundles` from
 * `we-seed.json`'s `examples` list and the files under `bundles/examples/`.
 */
import type { ExampleEntry, ExampleSummary } from '@we/schema-shared';

export const seedExamples: ExampleSummary[] = [
  {
    id: 'field-notes',
    name: 'Field Notes',
    description: 'A community journal for a mapping collective: an issue of named slots, an archive and a reader.',
    icon: 'newspaper',
    labels: {
      archetype: ['journal', 'magazine'],
      community: ['mapping collective', 'field club', 'research group'],
      mood: ['editorial', 'raw', 'printed'],
      density: 'dense',
    },
    contents: {
      views: ['Issue', 'Archives', 'Read'],
      themes: ['Newsprint'],
      parts: ['Die-cut masthead', 'Recent soundings', 'Feature index', 'Plate grid', 'On the radar'],
      kinds: ['Discipline', 'Contributor', 'Chapter', 'Dispatch', 'Issue', 'Pitch'],
    },
  },
  {
    id: 'shared-ground',
    name: 'Shared Ground',
    description: 'A declaration to sign: principles over living drawings, a sign-on form and its signatories.',
    icon: 'scroll',
    labels: {
      archetype: ['declaration', 'manifesto', 'landing page'],
      community: ['movement', 'coalition', 'open-source project'],
      mood: ['calm', 'editorial', 'alive'],
      density: 'airy',
    },
    contents: {
      views: ['Declaration', 'About'],
      themes: ['Paper', 'Grove'],
      parts: ['Principle chapter', 'Reading index', 'Living hero', 'Sign-on form', 'Signatories', 'Summary and words'],
      kinds: ['Signature'],
    },
  },
  {
    id: 'hollyhock',
    name: 'Hollyhock Commons',
    description: 'A community garden’s social space: a feed, chat, events with RSVPs and the people in it.',
    icon: 'flower',
    labels: {
      archetype: ['social', 'feed', 'chat', 'events', 'directory'],
      community: ['community garden', 'neighbourhood collective'],
      mood: ['airy', 'warm', 'natural'],
      density: 'airy',
    },
    contents: {
      views: ['Home', 'Chat', 'Events', 'Members', 'Notifications', 'Profile'],
      themes: ['Garden', 'Paper', 'Dusk'],
      parts: [
        'Post card',
        'Poll choices',
        'Composer',
        'Garden almanac',
        'Event row',
        'Message group',
        'Member card',
        'Notification row',
      ],
      kinds: ['Gardener', 'Almanac', 'Notice'],
    },
  },
] as unknown as ExampleSummary[];

/** Every example whole. A separate module, so the app's first load carries none of them. */
export const loadSeedExamples = (): Promise<ExampleEntry[]> =>
  import('./seedExampleData.generated').then((module) => module.seedExampleData);
