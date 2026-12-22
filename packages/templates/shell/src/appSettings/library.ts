/**
 * Library & modules: the app around every space, the templates spaces are built from, the apps
 * installed, and the modules that work everywhere.
 *
 * WE's own drawing of what Settings' Apps and Modules pages read and change (`weApp.templates`,
 * `weApp.bundles`, `weApp.spaces.moduleInstallSettings`): the same stores and actions, laid out as the
 * panel's cards.
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import { refusedTemplatesGroup, setUpPicker } from '../Settings.schema.ts';
import { panelCard, pill, tileIcon, words } from '../spaces/panelParts.ts';
import { settingRow, smallButton, weArea } from './parts.ts';

/** A ghost button holding only a glyph, named for whoever cannot see it. */
function iconButton(
  icon: string,
  label: string,
  onClick: SchemaProp,
  extra: Record<string, SchemaProp> = {},
): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: label, placement: 'top' },
    children: [
      {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', label, onClick, flexShrink: '0', ...extra },
        children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }],
      },
    ],
  };
}

/** A row's name with the small badges that sit beside it. */
function nameWith(name: Content, badges: SchemaNode[]): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'related', ay: 'center', wrap: true, minWidth: '0' },
    children: [words([name], { fontSize: '200', fontWeight: 'medium' }), ...badges],
  };
}

/** Shown while `condition` holds. */
const showIf = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});

// ── The app around every space ──────────────────────────────────────────────

const APPS = 'weApp.templates.appTemplateOptions';

/** The app you are in, and the choice of another; then the copies of your own, which you can delete. */
const shellCard: SchemaNode = panelCard({
  title: 'The app around every space',
  sub: 'The rail, inbox and search you see in every space. Spaces choose their own template inside it.',
  children: [
    {
      type: '$each',
      props: { items: { $: `${APPS}.filter(app, app.value == weApp.templates.appTemplateId)` }, as: 'current' },
      children: [
        settingRow(
          { $: 'current.label' },
          {
            icon: { $: "current.icon ? current.icon : 'app-window'" },
            sub: {
              $: "current.editable ? 'A copy of your own · yours alone, the same in every space' : 'Built in · yours alone, the same in every space'",
            },
            divided: false,
            end: {
              type: 'we-select',
              props: {
                label: 'The app you are in',
                options: { $: APPS },
                value: { $: 'weApp.templates.appTemplateId' },
                size: 'sm',
                onChange: { $invoke: 'weApp.templates.setAppTemplate', args: [{ $: 'event.detail' }] },
              },
            },
          },
        ),
      ],
    },
    {
      type: '$each',
      props: {
        items: { $: `${APPS}.filter(app, app.editable && app.value != weApp.templates.appTemplateId)` },
        as: 'app',
      },
      children: [
        settingRow(
          { $: 'app.label' },
          {
            icon: { $: "app.icon ? app.icon : 'app-window'" },
            sub: 'A copy of your own',
            end: iconButton('trash', 'Delete this app', {
              $invoke: 'weApp.templates.deleteTemplate',
              args: [{ $: 'app.value' }],
            }),
          },
        ),
      ],
    },
  ],
});

// ── Templates ───────────────────────────────────────────────────────────────

/** One template: its glyph, name and where it came from; installed, default, and delete. */
const templateRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    wrap: true,
    width: '100%',
    minWidth: '0',
    py: 'item',
    borderTop: { $: "template.id != first(weApp.templates.templateManagementList).id ? '1px solid border' : '0'" },
  },
  children: [
    tileIcon({ $: "template.icon ? template.icon : 'layout'" }, '', 'sm'),
    {
      type: 'Column',
      props: { gap: '0', flex: '1 1 12rem', minWidth: '0' },
      children: [
        nameWith({ $: 'template.name' }, [
          showIf('template.isDefault', pill('Default', { tone: 'accent' })),
          showIf('template.isBuiltIn', pill('Built in')),
          showIf('template.fromApp', pill({ $: '`From ${template.fromApp}`' })),
        ]),
        showIf(
          'template.description',
          words([{ $: 'template.description' }], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' }),
        ),
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', flexShrink: '0' },
      children: [
        showIf(
          'template.isInstalled && !template.isDefault',
          smallButton(
            'Make default',
            { $invoke: 'weApp.templates.setDefaultTemplate', args: [{ $: 'template.id' }] },
            { variant: 'ghost' },
          ),
        ),
        // A template of your own can be put away without deleting it; WE's are always there.
        showIf('!template.isBuiltIn', {
          type: 'we-switch',
          props: {
            label: { $: '`${template.name} installed`' },
            checked: { $: 'template.isInstalled' },
            size: 'sm',
            onChange: { $invoke: 'weApp.templates.toggleInstalled', args: [{ $: 'template.id' }] },
          },
        }),
        // Never one an installed app brought: that goes with the app.
        showIf(
          '!template.isBuiltIn && !template.fromApp',
          iconButton('trash', 'Delete this template', {
            $invoke: 'weApp.templates.deleteTemplate',
            args: [{ $: 'template.id' }],
          }),
        ),
      ],
    },
  ],
};

const templatesCard: SchemaNode = panelCard({
  title: 'Templates',
  sub: 'What your spaces are built from. A new space starts from the default.',
  children: [
    {
      type: '$each',
      props: { items: { $: 'weApp.templates.templateManagementList' }, as: 'template' },
      children: [templateRow],
    },
    refusedTemplatesGroup(),
    settingRow("Show others' template changes as they happen", {
      sub: 'Off, you are told and choose when to update. Your own changes, and any template you are editing, always update.',
      end: {
        type: 'we-switch',
        props: {
          label: "Show others' template changes as they happen",
          checked: { $: 'weApp.templates.followTemplateUpdates' },
          onChange: { $invoke: 'weApp.templates.setFollowTemplateUpdates', args: [{ $: 'event.detail' }] },
        },
      },
    }),
  ],
});

// ── Installed apps ──────────────────────────────────────────────────────────

/** One installed app, as a small card in the grid: its glyph, name and version, and what it offers. */
const appCard: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    p: '200',
    r: 'control',
    border: '1px solid border',
    flex: '1 1 16rem',
    minWidth: '0',
  },
  children: [
    tileIcon({ $: "app.icon ? app.icon : 'app-window'" }, 'accent', 'sm'),
    {
      type: 'Column',
      props: { gap: '0', flex: '1', minWidth: '0' },
      children: [
        words([{ $: 'app.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
        words([{ $: "app.from == 'deployment' ? `Built in · v${app.version}` : `From a file · v${app.version}`" }], {
          fontSize: '100',
          color: 'text-muted',
        }),
      ],
    },
    showIf(
      "app.setUp == 'available'",
      smallButton('Set up a space…', { $invoke: 'weApp.bundles.openSetUp', args: [{ $: 'app.id' }] }),
    ),
    showIf("app.setUp == 'done'", pill('Set up', { tone: 'success', icon: 'check' })),
    showIf(
      "app.from == 'file'",
      iconButton(
        'trash',
        'Remove this app',
        { $invoke: 'weApp.bundles.removeBundle', args: [{ $: 'app.id' }] },
        { disabled: { $: 'weApp.bundles.busy' } },
      ),
    ),
  ],
};

/** Install from a file, drawn as a small button rather than the drop area's large box. */
const installButton: SchemaNode = {
  type: 'we-file-upload',
  props: {
    accept: '.json,application/json',
    label: 'Install an app from a file',
    disabled: { $: 'weApp.bundles.busy' },
    onChange: { $invoke: 'weApp.bundles.installFromFile', args: [{ $: 'event.detail' }] },
    direction: 'row',
    gap: 'related',
    p: '0',
    px: '250',
    py: '100',
    minHeight: '0',
    r: 'control',
    border: '1px solid border',
    color: 'text',
    fontSize: '200',
    flexShrink: '0',
  },
  children: [{ type: 'we-icon', props: { name: 'package', size: 'xs' } }, 'Install from a file'],
};

const appsCard: SchemaNode = panelCard({
  title: 'Installed apps',
  sub: 'A whole interface as data: its chrome, templates, theme and kinds of record. It cannot bring code.',
  action: {
    type: 'Row',
    props: { gap: 'related', ay: 'center', wrap: true, flexShrink: '0' },
    children: [
      installButton,
      smallButton('Browse library', { $invoke: 'shell.openView', args: ['marketplace'] }, { icon: 'book-open' }),
    ],
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.bundles.installed)' },
        then: {
          type: 'Row',
          props: { gap: 'related', wrap: true, width: '100%', pt: '100' },
          children: [
            { type: '$each', props: { items: { $: 'weApp.bundles.installed' }, as: 'app' }, children: [appCard] },
          ],
        },
        else: words(['No apps installed yet.'], { fontSize: '100', color: 'text-muted' }),
      },
    },
    settingRow('Make one from this space', {
      sub: 'Its layout, look, kinds of record and flows, for somebody else to start a space like it.',
      end: [
        {
          type: 'we-button',
          props: {
            variant: 'outline',
            size: 'sm',
            gap: '150',
            disabled: { $: 'weApp.bundles.busy' },
            onClick: { $invoke: 'weApp.bundles.exportSpace' },
          },
          children: [{ type: 'we-icon', props: { name: 'export', size: 'xs' } }, 'Save as an app'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'outline',
            size: 'sm',
            gap: '150',
            disabled: { $: 'weApp.bundles.busy || !weApp.spaces.marketplaceJoined' },
            loading: { $: "weApp.bundles.marketplaceLoading == 'publish-marketplace'" },
            onClick: { $invoke: 'weApp.bundles.publishSpace' },
          },
          children: [{ type: 'we-icon', props: { name: 'storefront', size: 'xs' } }, 'Share in the Commons'],
        },
      ],
    }),
    setUpPicker,
  ],
});

// ── Modules ─────────────────────────────────────────────────────────────────

const MODULES = 'weApp.spaces.moduleInstallSettings';

/**
 * One module. A capability module has no chrome of its own and stays on: a template that mounts one
 * would break without it. The rest are a switch, yours alone, everywhere.
 */
const moduleRow: SchemaNode = settingRow(
  { $: 'mod.name' },
  {
    icon: { $: 'mod.icon' },
    sub: {
      $: "count(mod.capabilities) ? `${mod.description} · Can: ${join(mod.capabilities, ', ')}` : mod.description",
    },
    divided: { $: `mod.id != first(${MODULES}).id` },
    end: {
      type: '$if',
      props: {
        condition: { $: "mod.surface == 'capability'" },
        then: pill('Always on'),
        else: {
          type: 'we-switch',
          props: {
            label: { $: 'mod.name' },
            checked: { $: 'mod.installed' },
            onChange: { $invoke: 'weApp.spaces.setModuleInstalled', args: [{ $: 'mod.id' }, { $: 'event.detail' }] },
          },
        },
      },
    },
  },
);

const modulesCard: SchemaNode = showIf(
  `count(${MODULES})`,
  panelCard({
    title: 'Modules',
    sub: 'Features that work everywhere. Turn one off and it leaves every space, for you only. A community still decides which panels run in its own space.',
    children: [{ type: '$each', props: { items: { $: MODULES }, as: 'mod' }, children: [moduleRow] }],
  }),
);

// ── What the modules do ─────────────────────────────────────────────────────

const SETTINGS = 'weApp.spaces.agentModuleSettings';
const setSetting = (value?: SchemaProp): SchemaProp => ({
  $invoke: 'weApp.spaces.setAgentModuleSetting',
  args: [{ $: 'setting.group' }, { $: 'setting.key' }, ...(value ? [value] : [])],
});

/** One setting a module declares: a switch, a choice or a value, and a way back to the default. */
const settingControl: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "setting.type == 'boolean'" },
    then: {
      type: 'we-switch',
      props: {
        label: { $: 'setting.label' },
        checked: { $: 'setting.value' },
        disabled: { $: 'setting.locked' },
        onChange: setSetting({ $: 'event.detail' }),
      },
    },
    else: {
      type: '$if',
      props: {
        condition: { $: "setting.type == 'enum'" },
        then: {
          type: 'we-select',
          props: {
            size: 'sm',
            label: { $: 'setting.label' },
            options: { $: 'setting.options' },
            value: { $: 'setting.value' },
            disabled: { $: 'setting.locked' },
            onChange: setSetting({ $: 'event.detail' }),
          },
        },
        else: {
          type: 'we-input',
          props: {
            size: 'sm',
            label: { $: 'setting.label' },
            value: { $: 'setting.value' },
            disabled: { $: 'setting.locked' },
            onInput: setSetting({ $: 'event.detail' }),
          },
        },
      },
    },
  },
};

const moduleSettingsCard: SchemaNode = showIf(
  `count(${SETTINGS})`,
  panelCard({
    title: 'What these modules do',
    sub: 'Your own answers, in every space. Where a community decides differently for its space, the more cautious one stands.',
    children: [
      {
        type: '$each',
        props: { items: { $: SETTINGS }, as: 'setting' },
        children: [
          settingRow(
            { $: 'setting.label' },
            {
              sub: {
                $: "setting.locked ? 'Set by this deployment, so it cannot be changed here.' : (setting.description ?? '')",
              },
              divided: { $: `setting.key != first(${SETTINGS}).key || setting.group != first(${SETTINGS}).group` },
              end: [
                pill({ $: 'setting.groupLabel' }),
                showIf('setting.set', smallButton('Use default', setSetting(), { variant: 'ghost' })),
                settingControl,
              ],
            },
          ),
        ],
      },
    ],
  }),
);

export const libraryArea: Omit<RouteSchema, 'path'> = weArea([
  shellCard,
  templatesCard,
  appsCard,
  modulesCard,
  moduleSettingsCard,
]);
