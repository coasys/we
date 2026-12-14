import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { sectionCard, WE_VOCABULARY } from '@we/template-kit';

/**
 * Advanced — what only somebody building the space needs: its Social DNA's built-in vocabulary
 * classes and its policy. The sidebar's Social DNA lists the space's Record types, Flows and Templates
 * (with their Themes, Views and Blocks); WE's vocabulary classes are not blocks and are not there, so
 * each is a row here, opening its page, and the policy is another.
 *
 * Like Vocabulary, it is about the space on screen: the Social DNA page is the open space's, so for
 * another row being configured it says so and offers to open that space.
 */

/** Whether the template on screen has a page at `/dna` — where a space's Social DNA is drawn. */
const HAS_DNA_PAGE = { $: "count(filter(weApp.templates.currentTemplate.routes, { path: '/dna' }))" };

/** The space being configured is the one on screen, the one whose page `/dna` is. */
const IS_OPEN_SPACE = { $: 'space.id == weApp.spaces.currentDataset.id' };

/** A row that goes to a place: its label, and an arrow. */
const goingRow = (label: string, icon: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', width: '100%', onClick },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: '200', width: '100%' },
      children: [
        { type: 'we-icon', props: { name: icon, color: 'text-muted' } },
        { type: 'we-text', props: { flex: '1', textAlign: 'start' }, children: [label] },
        { type: 'we-icon', props: { name: 'arrow-right', color: 'text-faint' } },
      ],
    },
  ],
});

/**
 * Close the settings and show a focus of the Social DNA page. The focus rides in the navigation's own
 * query, so it is on the page's address as it opens rather than set on whatever page was there before.
 */
const openDna = (focus: string): SchemaProp[] => [
  { $invoke: 'shell.closeSpaceSettings' },
  {
    $invoke: 'navigation.navigate',
    args: [{ $: "navigation.spacePath + '/dna'" }, { query: { dna: focus } }],
  },
];

/** One of WE's vocabulary classes: its page, which lists its records (`?dna=model|<class>`). */
const vocabularyRows = WE_VOCABULARY.map((cls) => goingRow(cls.label, cls.icon, openDna(`model|${cls.name}`)));

const openSpaceFirst: SchemaNode = {
  type: 'Column',
  props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label', tag: 'span' }, children: ['Social DNA'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', tag: 'p', color: 'text-faint' },
          children: ["A space's Social DNA is read from the space itself, so this one has to be open to see it."],
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        alignSelf: 'start',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: [
        { type: 'we-text', props: { variant: 'label', tag: 'span' }, children: ['Open this space'] },
        { type: 'we-icon', props: { name: 'arrow-right' } },
      ],
    },
  ],
};

const builtInAndPolicy: SchemaNode = {
  type: '$if',
  props: {
    condition: HAS_DNA_PAGE,
    then: {
      type: '$if',
      props: {
        condition: IS_OPEN_SPACE,
        then: sectionCard({
          title: 'Social DNA',
          description: 'The built-in record types, and who may do what.',
          children: [...vocabularyRows, goingRow('Policy', 'scales', openDna('policy'))],
        }),
        else: openSpaceFirst,
      },
    },
  },
};

export const spaceAdvancedSection: SchemaNode = {
  type: 'Column',
  props: { gap: '400', width: '100%' },
  children: [builtInAndPolicy],
};
