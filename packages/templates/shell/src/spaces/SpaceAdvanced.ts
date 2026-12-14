import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  pickerRow,
  sectionCard,
  SPACE_TEMPLATE_CHOICES,
  SPACE_THEME_CHOICES,
  templateChoice,
  themeChoice,
} from '@we/template-kit';

/**
 * Advanced — what only somebody building the space needs: its Social DNA's built-in classes and
 * policy, the templates and themes it can wear, and the views that can take the place of one of its
 * parts. They were rows of the space's sidebar; the sidebar lists what a member uses, and these are
 * here, with the same pickers and the same actions.
 *
 * Like Vocabulary, it is about the space on screen: the pickers read it (`spaceSettings.currentSpace`).
 */

/** Whether the template on screen has a page at `/dna` — where a space's Social DNA is drawn. */
const HAS_DNA_PAGE = { $: "count(filter(weApp.templates.currentTemplate.routes, { path: '/dna' }))" };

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

/** Close the settings and show a focus of the Social DNA page — the page the tree's rows opened. */
const openDna = (focus: string): SchemaProp[] => [
  { $invoke: 'shell.closeSpaceSettings' },
  { $invoke: 'navigation.navigate', args: [{ $: "navigation.spacePath + '/dna'" }] },
  { $invoke: 'navigation.setParam', args: ['dna', focus] },
];

const builtInAndPolicy: SchemaNode = {
  type: '$if',
  props: {
    condition: HAS_DNA_PAGE,
    then: sectionCard({
      title: 'Social DNA',
      description: 'The classes WE ships with, and who may do what.',
      children: [goingRow('Built in', 'cube', openDna('all')), goingRow('Policy', 'scales', openDna('policy'))],
    }),
  },
};

/** The + beside a list's title: make another. */
const newButton = (label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'soft', size: 'sm', onClick },
  children: [
    { type: 'we-icon', props: { name: 'plus' } },
    { type: 'we-text', children: [label] },
  ],
});

const templatesCard: SchemaNode = sectionCard({
  title: 'Space templates',
  aside: newButton('New template', { $invoke: 'shell.startFresh' }),
  children: [
    {
      type: '$each',
      props: { items: { $: SPACE_TEMPLATE_CHOICES }, as: 'template' },
      children: [pickerRow(templateChoice())],
    },
  ],
});

const themesCard: SchemaNode = sectionCard({
  title: 'Themes',
  aside: newButton('New theme', { $invoke: 'shell.startThemeFork' }),
  children: [
    {
      type: '$each',
      props: { items: { $: SPACE_THEME_CHOICES }, as: 'theme' },
      children: [pickerRow(themeChoice())],
    },
  ],
});

/** The parts of the space that have views to show in their place. */
const SLOTS_WITH_VIEWS = 'spaceSettings.viewSlots.filter(s, count(s.options) > 0)';

/** Show a view in its part for this reader, or — where it is already shown — go back to the default. */
const showView = (toggle: boolean): SchemaProp => ({
  $invoke: 'navigation.setParam',
  args: [
    { $: "'view-' + slot.id" },
    {
      $: toggle ? "navigation.params['view-' + slot.id] == option.id ? null : option.id" : 'option.id',
    },
  ],
});

/**
 * The views this space can show in place of one of its own parts, under the part they would take.
 * Pressing one shows it there for this reader, and pressing it again goes back to the space's default.
 * Making one the default for everyone is in Features. The + makes a new one for a part, named in the
 * host's dialog.
 */
const viewsCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(spaceSettings.viewSlots) > 0' },
    then: sectionCard({
      title: 'Views',
      aside: {
        type: '$if',
        props: {
          condition: { $: 'shell' },
          then: {
            type: 'DropdownMenu',
            props: {
              triggerIcon: 'plus',
              triggerVariant: 'ghost',
              triggerTitle: 'New view',
              size: 'xs',
              itemSize: 'sm',
              placement: 'bottom-end',
              items: { $: "spaceSettings.viewSlots.map(s, { id: s.id, label: 'For ' + s.label })" },
              onSelect: { $invoke: 'shell.startView', args: [{ $: 'find(spaceSettings.viewSlots, { id: arg.id })' }] },
            },
          },
        },
      },
      children: [
        {
          type: '$each',
          props: { items: { $: SLOTS_WITH_VIEWS }, as: 'slot' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'slot.options' }, as: 'option' },
              children: [
                pickerRow({
                  icon: { $: 'option.icon' },
                  label: { $: "option.name + ' · ' + slot.label" },
                  selected: { $: "navigation.params['view-' + slot.id] == option.id" },
                  select: showView(true),
                  // Edit it where it is drawn: shown in its part, then the editor opened on it. Only a
                  // stored copy, and one of the space's own only for whoever runs the space.
                  actions: [
                    {
                      icon: 'pencil-simple',
                      tooltip: 'Edit this view',
                      when: {
                        $: 'shell && option.editable && (!option.fromSpace || spaceSettings.canAdministerCurrentSpace)',
                      },
                      onClick: [showView(false), { $invoke: 'shell.editView', args: [{ $: 'option.id' }] }],
                    },
                  ],
                }),
              ],
            },
          ],
        },
      ],
    }),
  },
};

export const spaceAdvancedSection: SchemaNode = {
  type: 'Column',
  props: { gap: '400', width: '100%' },
  children: [builtInAndPolicy, templatesCard, themesCard, viewsCard],
};
