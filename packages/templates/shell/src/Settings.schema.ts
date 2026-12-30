/**
 * Settings — Shell template for account settings
 *
 * Grouped as a person thinks about it: their account (profile, security, plan, logging out), the
 * devices and apps that act as them, and this app — how it looks and what it does. The account and
 * device pages live in `AccountSettingsPages.ts`.
 */

import type { RouteSchema, SchemaNode, TemplateSchema } from '@we/schema-shared';
import { expr } from '@we/schema-shared';

import {
  changeHostAction,
  devicesPage,
  logOutAction,
  planPage,
  profilePage,
  securityPage,
  thisDevicePage,
} from './AccountSettingsPages.ts';
import { aiSection, modelAdminError } from './AiSettings.schema.ts';
import { spaceChecklist } from './BundlePrompt.schema.ts';
import { hostingLocalState, hostingSection } from './HostingSettings.schema.ts';
import { keyLogPage } from './IdentitySettingsPages.ts';
import { languagesLocalState, languagesSection } from './LanguageSettings.schema.ts';
import { notificationsPage } from './NotificationSettings.schema.ts';
import { billingPage, coasysAccountPage, executorPage, platformAccountLocalState } from './PlatformSettingsPages.ts';
import {
  backup,
  connectedApps,
  executorSettings,
  executorSettingsLocalState,
  executorSupport,
  logging,
  loggingLocalState,
  networkLocalState,
  peerNetwork,
  runtimeError,
  trustedAgents,
} from './RuntimeSettings.schema.ts';
import { advancedDatasetsSection } from './spaces/AdvancedDatasets.ts';
import { recordUpgradeSection } from './spaces/RecordUpgrade.ts';
import { spaceSettingsPage } from './spaces/SpaceSettings.ts';
import { spacesListSection } from './spaces/SpacesList.ts';

const pageHeader: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: 'gear', size: 'md' } },
    { type: 'we-text', props: { variant: 'heading-md' }, children: ['Settings'] },
  ],
};

/**
 * Which app you are in — the chrome around every space. Yours alone, and the same in every space:
 * which app you use is a fact about you, not about the community on screen.
 */
const appSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['App'] },
    {
      type: 'we-form-field',
      props: {
        label: 'The app you are in',
        description:
          'The chrome around every space: your spaces, the module rail, and whatever an app of your own arranges around them. Yours alone.',
        size: 'sm',
      },
      children: [
        {
          type: 'we-select',
          props: {
            options: { $: 'weApp.templates.appTemplateOptions' },
            value: { $: 'weApp.templates.appTemplateId' },
            size: 'sm',
            onChange: { $invoke: 'weApp.templates.setAppTemplate', args: [{ $: 'event.detail' }] },
          },
        },
      ],
    },
    /*
      The apps that are yours to delete — the copies, never WE's own. Apps are left out of the template
      list below, which is the only other place a template is deleted from, so without this a fork of
      the app could be made and never removed. Deleting the one you are in puts you back in WE's.
    */
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.templates.appTemplateOptions.filter(app, app.editable))' },
        then: {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: ['Your apps'] },
            {
              type: '$each',
              props: { items: { $: 'weApp.templates.appTemplateOptions.filter(app, app.editable)' }, as: 'app' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'peers', ay: 'center', p: '300', r: '200' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
                      children: [
                        { type: 'we-icon', props: { name: { $: "app.icon ? app.icon : 'app-window'" }, size: '500' } },
                        {
                          type: 'we-text',
                          props: { variant: 'body', fontWeight: 'medium', truncate: true },
                          children: [{ $: 'app.label' }],
                        },
                      ],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'app.value == weApp.templates.appTemplateId' },
                        then: { type: 'we-tag', props: { tone: 'accent' }, children: ['In use'] },
                      },
                    },
                    {
                      type: 'we-tooltip',
                      props: { content: 'Delete this app', placement: 'top' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'ghost',
                            size: 'sm',
                            label: 'Delete this app',
                            onClick: { $invoke: 'weApp.templates.deleteTemplate', args: [{ $: 'app.value' }] },
                          },
                          children: [{ type: 'we-icon', props: { name: 'trash', size: 'xs', color: 'danger-text' } }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

/**
 * Apps — installed from a file, or built into this deployment — and setting a space up for one.
 *
 * Installing only reads the file and asks: the prompt is host chrome (`BundlePrompt.schema.ts`), and
 * nothing is written until it is answered. An app's record types and sections belong to spaces, so
 * "Set up a space…" lists the spaces this agent runs and sets up the ones ticked — the same list the
 * prompt shows — and nobody is offered a space they do not run.
 */
/** Setting more spaces up for an app already installed — the prompt's checklist, on its own. */
export const setUpPicker: SchemaNode = {
  type: '$if',
  props: {
    // A community pack's is drawn in the library, where it was pressed.
    condition: { $: 'weApp.bundles.setUpPicker && !weApp.bundles.setUpPicker.pack' },
    then: {
      type: 'we-modal',
      props: { size: 'sm', close: { $invoke: 'weApp.bundles.closeSetUp' } },
      children: [
        {
          type: 'we-text',
          slot: 'header',
          props: { variant: 'heading-sm', tag: 'h2' },
          children: [{ $: '`Set up spaces for ${weApp.bundles.setUpPicker.name}`' }],
        },
        spaceChecklist([
          'Each space you tick gets the kinds of record and the views the app works with, for everyone in it.',
        ]),
        {
          type: 'Row',
          slot: 'footer',
          props: { ax: 'end', gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: { variant: 'ghost', onClick: { $invoke: 'weApp.bundles.closeSetUp' } },
              children: ['Cancel'],
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                disabled: { $: '!weApp.bundles.spaceChoices.exists(c, c.chosen)' },
                loading: { $: 'weApp.bundles.busy' },
                onClick: { $invoke: 'weApp.bundles.confirmSetUp' },
              },
              children: ['Set up'],
            },
          ],
        },
      ],
    },
  },
};

const appsSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Apps'] },
    {
      type: 'we-text',
      props: { variant: 'body', color: 'text-muted' },
      children: [
        'An app is a whole interface as data — its chrome, templates, theme and the kinds of record it is about. It cannot bring code: it arranges what the app already has.',
      ],
    },
    {
      type: '$each',
      props: { items: { $: 'weApp.bundles.installed' }, as: 'app' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', p: '300', r: '200', wrap: true },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
              children: [
                { type: 'we-icon', props: { name: { $: "app.icon ? app.icon : 'app-window'" }, size: '500' } },
                {
                  type: 'Column',
                  props: { minWidth: '0' },
                  children: [
                    {
                      type: 'we-text',
                      props: { variant: 'body', fontWeight: 'medium', truncate: true },
                      children: [{ $: 'app.name' }],
                    },
                    {
                      type: 'we-text',
                      props: { variant: 'label', color: 'text-muted' },
                      children: [
                        {
                          $: "app.from == 'deployment' ? `Version ${app.version}, built in` : `Version ${app.version}`",
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: "app.setUp == 'available'" },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    disabled: { $: 'weApp.bundles.busy' },
                    onClick: { $invoke: 'weApp.bundles.openSetUp', args: [{ $: 'app.id' }] },
                  },
                  children: ['Set up a space…'],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: "app.setUp == 'done'" },
                then: { type: 'we-tag', props: { tone: 'success' }, children: ['Set up in your spaces'] },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: "app.from == 'file'" },
                then: {
                  type: 'we-tooltip',
                  props: { content: 'Remove this app', placement: 'top' },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        variant: 'ghost',
                        size: 'sm',
                        label: 'Remove this app',
                        disabled: { $: 'weApp.bundles.busy' },
                        onClick: { $invoke: 'weApp.bundles.removeBundle', args: [{ $: 'app.id' }] },
                      },
                      children: [{ type: 'we-icon', props: { name: 'trash', size: 'xs', color: 'danger-text' } }],
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
    {
      type: 'we-file-upload',
      props: {
        accept: '.json,application/json',
        disabled: { $: 'weApp.bundles.busy' },
        onChange: { $invoke: 'weApp.bundles.installFromFile', args: [{ $: 'event.detail' }] },
      },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', ax: 'center', p: '300' },
          children: [
            { type: 'we-icon', props: { name: 'package', color: 'text-muted' } },
            { type: 'we-text', children: ['Install an app from a file'] },
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', wrap: true },
      children: [
        {
          type: 'we-text',
          props: { variant: 'label', color: 'text-muted', flex: '1' },
          children: [
            'Or make one from the space you are in: its layout, look, kinds of record and flows, for somebody else to start a space like it.',
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            disabled: { $: 'weApp.bundles.busy' },
            onClick: { $invoke: 'weApp.bundles.exportSpace' },
          },
          children: [
            { type: 'we-icon', props: { name: 'export' } },
            { type: 'we-text', children: ['Save this space as an app'] },
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            disabled: { $: 'weApp.bundles.busy || !weApp.spaces.marketplaceJoined' },
            loading: { $: "weApp.bundles.marketplaceLoading == 'publish-marketplace'" },
            onClick: { $invoke: 'weApp.bundles.publishSpace' },
          },
          children: [
            { type: 'we-icon', props: { name: 'storefront' } },
            { type: 'we-text', children: ['Share it in the Commons'] },
          ],
        },
      ],
    },
    setUpPicker,
  ],
};

const templatesSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Templates'] },
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'weApp.templates.templateManagementList' }, as: 'template' },
          children: [
            {
              type: 'Row',
              props: {
                gap: 'peers',
                ay: 'center',
                p: '300',
                r: '200',
                bg: { $: "template.isDefault ? 'accent-soft' : 'transparent'" },
              },
              children: [
                // Template icon + name
                {
                  type: 'Row',
                  props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
                  children: [
                    { type: 'we-icon', props: { name: { $: 'template.icon' }, size: '500' } },
                    {
                      type: 'Column',
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'body', fontWeight: 'medium' },
                          children: [{ $: 'template.name' }],
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'template.description' },
                            then: {
                              type: 'we-text',
                              props: { variant: 'label' },
                              children: [{ $: 'template.description' }],
                            },
                          },
                        },
                      ],
                    },
                  ],
                },

                // Built-in badge
                {
                  type: '$if',
                  props: {
                    condition: { $: 'template.isBuiltIn' },
                    then: {
                      type: 'we-tag',
                      props: {},
                      children: ['Built-in'],
                    },
                  },
                },

                // Install toggle (custom templates only)
                {
                  type: '$if',
                  props: {
                    condition: { $: '!template.isBuiltIn' },
                    then: {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center' },
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'label' },
                          children: ['Installed'],
                        },
                        {
                          type: 'we-switch',
                          props: {
                            checked: { $: 'template.isInstalled' },
                            size: 'sm',
                            onChange: {
                              $invoke: 'weApp.templates.toggleInstalled',
                              args: [{ $: 'template.id' }],
                            },
                          },
                        },
                      ],
                    },
                  },
                },

                // Default radio button (only shown if template is installed)
                {
                  type: '$if',
                  props: {
                    condition: { $: 'template.isInstalled' },
                    then: {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center' },
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'label' },
                          children: ['Default'],
                        },
                        {
                          type: 'we-radio',
                          props: {
                            checked: { $: 'template.isDefault' },
                            name: 'default-template',
                            value: { $: 'template.id' },
                            onChange: {
                              $invoke: 'weApp.templates.setDefaultTemplate',
                              args: [{ $: 'template.id' }],
                            },
                          },
                        },
                      ],
                    },
                  },
                },

                // Where it came from, when an installed app brought it — removed with that app.
                {
                  type: '$if',
                  props: {
                    condition: { $: 'template.fromApp' },
                    then: {
                      type: 'we-tag',
                      props: {},
                      children: [{ $: '`From ${template.fromApp}`' }],
                    },
                  },
                },

                // Delete button (custom templates only, and never one an installed app brought)
                {
                  type: '$if',
                  props: {
                    condition: { $: '!template.isBuiltIn && !template.fromApp' },
                    then: {
                      type: 'we-button',
                      props: {
                        variant: 'ghost',
                        size: 'sm',
                        onClick: {
                          $invoke: 'weApp.templates.deleteTemplate',
                          args: [{ $: 'template.id' }],
                        },
                      },
                      children: [
                        {
                          type: 'we-icon',
                          props: { name: 'trash', size: 'xs', color: 'danger-text' },
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    refusedTemplatesGroup(),
  ],
};

/**
 * Templates in the library that no longer validate. Without this they were in no list at all: not
 * offered, not deletable, and present only as a warning in the console on every boot.
 */
export function refusedTemplatesGroup(): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: 'count(weApp.templates.refusedTemplates)' },
      then: {
        type: 'Column',
        props: { gap: 'related', /* pinned: no family: space above a list */ pt: '300' },
        children: [
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ["Couldn't load"] },
          {
            type: 'we-text',
            props: { variant: 'label', color: 'text-muted' },
            children: [
              'These templates in your library no longer pass validation, so they cannot be used. ' +
                'Usually a copy made before a change to the template rules. Delete them, then copy the ' +
                'built-in again if you want it back.',
            ],
          },
          {
            type: '$each',
            props: { items: { $: 'weApp.templates.refusedTemplates' }, as: 'refused' },
            children: [
              {
                type: 'Row',
                props: { gap: 'peers', ay: 'center', p: '300', r: '200', bg: 'surface' },
                children: [
                  { type: 'we-icon', props: { name: 'warning', size: '500', color: 'warning-text' } },
                  {
                    type: 'Column',
                    props: { flex: '1', minWidth: '0' },
                    children: [
                      {
                        type: 'we-text',
                        props: { variant: 'body', fontWeight: 'medium' },
                        children: [{ $: 'refused.name' }],
                      },
                      {
                        type: 'we-text',
                        props: { variant: 'label', color: 'text-muted' },
                        children: [{ $: 'refused.reason' }],
                      },
                    ],
                  },
                  {
                    type: 'we-button',
                    props: {
                      variant: 'ghost',
                      size: 'sm',
                      label: 'Delete',
                      loading: { $: 'weApp.templates.operationLoading == `delete:${refused.id}`' },
                      onClick: { $invoke: 'weApp.templates.deleteRefusedTemplate', args: [{ $: 'refused.id' }] },
                    },
                    children: [{ type: 'we-icon', props: { name: 'trash', size: 'xs', color: 'danger-text' } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

/**
 * Whether a space's theme covers the whole window, or only the space's own content.
 *
 * Off by default, and phrased as something you opt into, because the two failure modes are not
 * symmetric: a dark or low-contrast community theme taking over the whole window makes this very
 * page hard to read, and this is the page you would come to to undo it. The other way round, a
 * space merely feels less immersive.
 *
 * The theme editor's toolbar can flip this for the length of an editing session without writing it
 * here — it is a preview there, and says so.
 */
/*
  What happens when somebody else saves the template on screen. Off, a notice offers the update and
  the page stays as it is until somebody presses it; on, it changes as they save. Your own changes,
  and any template you are editing, always follow.
*/
const templateUpdatesSection: SchemaNode = {
  type: 'Row',
  props: {
    ay: 'center',
    ax: 'between',
    gap: 'peers',
    p: '300',
    bg: 'surface',
    r: '300',
    border: '1px solid border',
  },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ["Show others' template changes as they happen"] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            'Off, when someone else changes the template you are looking at, you are told and choose when to update. On, it changes as they save it. Your own changes from another device, and any template you are editing, always update.',
          ],
        },
      ],
    },
    {
      type: 'we-switch',
      props: {
        checked: { $: 'weApp.templates.followTemplateUpdates' },
        onChange: { $invoke: 'weApp.templates.setFollowTemplateUpdates', args: [{ $: 'event.detail' }] },
      },
    },
  ],
};

const themeScopeSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Space themes'] },
    {
      type: 'Row',
      props: {
        ay: 'center',
        ax: 'between',
        gap: 'peers',
        p: '300',
        bg: 'surface',
        r: '300',
        border: '1px solid border',
      },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', flex: '1' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Let spaces theme the whole window'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                'Off, a space themes its own content and the shell keeps your theme. On, entering a space restyles everything, including these settings.',
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: 'weApp.themes.themeScopePreviewing' },
                then: {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'warning-text' },
                  children: ['A theme you are editing is previewing a different scope right now.'],
                },
              },
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            checked: { $: 'weApp.themes.themeScopeGlobal' },
            onChange: { $invoke: 'weApp.themes.setThemeScopeGlobal', args: [{ $: 'event.detail' }] },
          },
        },
      ],
    },
    {
      type: 'Row',
      props: {
        ay: 'center',
        ax: 'between',
        gap: 'peers',
        p: '300',
        bg: 'surface',
        r: '300',
        border: '1px solid border',
      },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', flex: '1' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Let templates bring their own theme'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                'On, switching to a template designed for a particular theme switches the look with it, and switching back restores what you had. Off, only you and the space decide the theme. A theme you pick for a space always wins either way.',
              ],
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            checked: { $: 'weApp.themes.useTemplateTheme' },
            onChange: { $invoke: 'weApp.themes.setUseTemplateTheme', args: [{ $: 'event.detail' }] },
          },
        },
      ],
    },
  ],
};

/**
 * Light, dark or the machine's choice, for every theme that comes in both: the person's own, a
 * space's and a card's alike. Always offered, since a space may wear a two-sided theme while the one
 * on screen here has a single look.
 */
const themeModeRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { fontWeight: 'medium' }, children: ['Light or dark'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: ['For themes that come in a light and a dark side.'],
        },
      ],
    },
    {
      type: 'we-select',
      props: {
        fit: true,
        value: { $: 'appearance.themeMode' },
        options: [
          { label: 'Follow system', value: 'system' },
          { label: 'Light', value: 'light' },
          { label: 'Dark', value: 'dark' },
        ],
        onChange: { $invoke: 'appearance.setThemeMode', args: [{ $: 'event.detail' }] },
      },
    },
  ],
};

/**
 * One of the person's display needs: a label, what it does, and a choice. See `displayPreferences`.
 *
 * Every one applies over whatever theme is on screen, a space's included — which is the point of
 * them, and why they sit apart from the themes rather than under one.
 */
const displayRow = (
  key: 'contrast' | 'textSize' | 'density' | 'motion',
  label: string,
  hint: string,
  options: { label: string; value: string }[],
  fallback: string | number,
): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1 1 16rem', minWidth: '0' },
      children: [
        { type: 'we-text', props: { fontWeight: 'medium' }, children: [label] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [hint] },
      ],
    },
    {
      type: 'we-select',
      props: {
        fit: true,
        // A select's values are strings, so a number is read back as one; the action turns it back.
        value: {
          $:
            typeof fallback === 'number'
              ? `(weApp.themes.displayPreferences.${key} ?? ${fallback}) + ''`
              : `weApp.themes.displayPreferences.${key} ?? '${fallback}'`,
        },
        options,
        onChange: {
          $invoke: 'weApp.themes.setDisplayPreference',
          args: [key, key === 'textSize' ? { $: 'event.detail * 1' } : { $: 'event.detail' }],
        },
      },
    },
  ],
});

const displaySection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Display'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: ['What you need to read comfortably. These apply in every space, whatever its theme.'],
        },
      ],
    },
    displayRow(
      'contrast',
      'Contrast',
      'More separates text, borders and controls from what is behind them.',
      [
        { label: 'Follow system', value: 'system' },
        { label: 'Standard', value: 'standard' },
        { label: 'More', value: 'more' },
      ],
      'system',
    ),
    // A theme may choose quieter text than the recommended floors, or links marked by colour alone,
    // for its look, if it says so; this holds every theme to the recommended levels. More contrast
    // already does.
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', flex: '1 1 16rem', minWidth: '0' },
          children: [
            { type: 'we-text', props: { fontWeight: 'medium' }, children: ['Recommended accessibility'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [
                'Hold every theme to the recommended contrast, and underline links in running text, even in a theme designed otherwise.',
              ],
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            label: 'Recommended accessibility',
            checked: {
              $: "weApp.themes.displayPreferences.recommendedAccessibility == true || weApp.themes.displayPreferences.contrast == 'more'",
            },
            disabled: { $: "weApp.themes.displayPreferences.contrast == 'more'" },
            onChange: {
              $invoke: 'weApp.themes.setDisplayPreference',
              args: ['recommendedAccessibility', { $: 'event.detail' }],
            },
          },
        },
      ],
    },
    displayRow(
      'textSize',
      'Text size',
      'Larger or smaller than the theme sets it.',
      [
        { label: '90%', value: '0.9' },
        { label: '100%', value: '1' },
        { label: '115%', value: '1.15' },
        { label: '130%', value: '1.3' },
        { label: '150%', value: '1.5' },
      ],
      1,
    ),
    displayRow(
      'density',
      'Density',
      'How much room things take.',
      [
        { label: 'Compact', value: 'compact' },
        { label: 'Normal', value: 'normal' },
        { label: 'Roomy', value: 'roomy' },
      ],
      'normal',
    ),
    displayRow(
      'motion',
      'Motion',
      'Reduced stops transitions and animations.',
      [
        { label: 'Follow system', value: 'system' },
        { label: 'Full', value: 'full' },
        { label: 'Reduced', value: 'reduced' },
      ],
      'system',
    ),
  ],
};

const themesSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Themes'] },
    themeModeRow,
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'weApp.themes.themeManagementList' }, as: 'theme' },
          children: [
            {
              // The fill is the block's, so the light-or-dark row under a theme sits inside its highlight.
              type: 'Column',
              props: { r: '200', bg: { $: "theme.isDefault ? 'accent-soft' : 'transparent'" } },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'peers', ay: 'center', p: '300' },
                  children: [
                    // Theme icon + name
                    {
                      type: 'Row',
                      props: { gap: 'peers', ay: 'center', flex: '1', minWidth: '0' },
                      children: [
                        { type: 'we-icon', props: { name: { $: 'theme.icon' }, size: '500' } },
                        {
                          type: 'we-text',
                          props: { variant: 'body', fontWeight: 'medium' },
                          children: [{ $: 'theme.name' }],
                        },
                      ],
                    },

                    // Says where the theme falls short of the recommended accessibility, as it has to;
                    // Display → Recommended accessibility holds it to the recommended levels.
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'theme.accessibility.contrast || theme.accessibility.links' },
                        then: {
                          type: 'we-tag',
                          props: {
                            title: {
                              $: "(theme.accessibility.contrast ? 'Some of its colours are quieter than the recommended contrast. ' : '') + (theme.accessibility.links ? 'Its links in running text are told apart by colour alone, and faintly. ' : '') + 'Turn on Recommended accessibility under Display to hold it to the recommended levels.'",
                            },
                          },
                          children: ['Below recommended'],
                        },
                      },
                    },

                    // Built-in badge
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'theme.isBuiltIn' },
                        then: {
                          type: 'we-tag',
                          props: {},
                          children: ['Built-in'],
                        },
                      },
                    },

                    // Install toggle (custom themes only)
                    {
                      type: '$if',
                      props: {
                        condition: { $: '!theme.isBuiltIn' },
                        then: {
                          type: 'Row',
                          props: { gap: 'related', ay: 'center' },
                          children: [
                            {
                              type: 'we-text',
                              props: { variant: 'label' },
                              children: ['Installed'],
                            },
                            {
                              type: 'we-switch',
                              props: {
                                checked: { $: 'theme.isInstalled' },
                                size: 'sm',
                                onChange: {
                                  $invoke: 'weApp.themes.setThemeInstalled',
                                  args: [{ $: 'theme.id' }, { $: 'event.detail' }],
                                },
                              },
                            },
                          ],
                        },
                      },
                    },

                    // Default radio button (only shown if theme is installed)
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'theme.isInstalled' },
                        then: {
                          type: 'Row',
                          props: { gap: 'related', ay: 'center' },
                          children: [
                            {
                              type: 'we-text',
                              props: { variant: 'label' },
                              children: ['Default'],
                            },
                            {
                              type: 'we-radio',
                              props: {
                                checked: { $: 'theme.isDefault' },
                                name: 'default-theme',
                                value: { $: 'theme.id' },
                                onChange: {
                                  $invoke: 'weApp.themes.setDefaultTheme',
                                  args: [{ $: 'theme.id' }],
                                },
                              },
                            },
                          ],
                        },
                      },
                    },

                    // Delete button (custom themes only)
                    {
                      type: '$if',
                      props: {
                        condition: { $: '!theme.isBuiltIn' },
                        then: {
                          type: 'we-button',
                          props: {
                            variant: 'ghost',
                            size: 'sm',
                            onClick: {
                              $invoke: 'weApp.themes.deleteTheme',
                              args: [{ $: 'theme.id' }],
                            },
                          },
                          children: [
                            {
                              type: 'we-icon',
                              props: { name: 'trash', size: 'xs', color: 'danger-text' },
                            },
                          ],
                        },
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** One module's row. The control differs by group, so it is passed in rather than branched on here. */
function moduleRow(control: SchemaNode): SchemaNode {
  return {
    type: 'Row',
    props: {
      ay: 'center',
      ax: 'between',
      gap: 'peers',
      p: '300',
      bg: 'surface',
      r: '300',
      border: '1px solid border',
    },
    children: [
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center' },
        children: [
          { type: 'we-icon', props: { name: { $: 'mod.icon' }, size: '500' } },
          {
            type: 'Column',
            props: { gap: 'tight' },
            children: [
              { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'mod.name' }] },
              {
                type: 'we-text',
                props: { variant: 'footnote', color: 'text-faint' },
                children: [{ $: 'mod.description' }],
              },
              /*
                What the module can reach — derived by the host from its manifest and what it
                contributes, so it cannot go stale. The contract used to carry a list every module
                wrote and nothing read; this is the row that reads it.
              */
              {
                type: '$if',
                props: {
                  condition: { $: 'count(mod.capabilities)' },
                  then: {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-faint' },
                    children: [{ $: "`Can: ${join(mod.capabilities, ', ')}`" }],
                  },
                },
              },
            ],
          },
        ],
      },
      control,
    ],
  };
}

/**
 * What each capability lets *you* decide, everywhere.
 *
 * The personal half of the settings a module declares — the community's half is the same rows in
 * space settings, and this one is written to the root dataset so no other member sees it. Rendered
 * from the declarations rather than written out, so a module that adds a setting appears here with
 * nothing to register; a deployment whose modules declare none renders no section at all.
 *
 * One control per row rather than the pair space settings shows, because there is no second audience
 * here: this is what you want everywhere, and a community's answer about its own space does not
 * overrule it — see `BINDING` in `moduleSettings.ts`. The only thing that can take the decision away
 * is the deployment, which is what the disabled control says. Explaining that is the whole job of the
 * sentence under the label: a switch that takes a press and springs back reads as broken.
 */
const agentModuleSettingsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.spaces.agentModuleSettings)' },
    then: {
      type: 'Column',
      props: { gap: 'peers', width: '100%' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            { type: 'we-text', props: { variant: 'heading-sm' }, children: ['What these modules do'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                'Your own answers, in every space. A community can decide differently for its own space, and where the two disagree the more cautious one stands.',
              ],
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: 'weApp.spaces.agentModuleSettings' }, as: 'setting' },
          children: [
            {
              type: 'Row',
              props: {
                width: '100%',
                gap: 'group',
                ay: 'center',
                p: '400',
                bg: 'surface',
                r: '300',
                border: '1px solid border',
              },
              children: [
                {
                  type: 'Column',
                  props: { gap: 'tight', flex: '1', minWidth: '0' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center', wrap: true },
                      children: [
                        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'setting.label' }] },
                        { type: 'we-badge', props: { size: 'xs' }, children: [{ $: 'setting.groupLabel' }] },
                      ],
                    },
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-faint' },
                      children: [
                        {
                          $: "setting.locked ? 'Set by this deployment, so it cannot be changed here.' : (setting.description ?? '')",
                        },
                      ],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'setting.set' },
                    then: {
                      type: 'we-tooltip',
                      props: { content: 'Stop deciding this' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'ghost',
                            size: 'xs',
                            onClick: {
                              $invoke: 'weApp.spaces.setAgentModuleSetting',
                              args: [{ $: 'setting.group' }, { $: 'setting.key' }],
                            },
                          },
                          children: ['Use default'],
                        },
                      ],
                    },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: "setting.type == 'boolean'" },
                    then: {
                      type: 'we-switch',
                      props: {
                        size: 'sm',
                        checked: { $: 'setting.value' },
                        disabled: { $: 'setting.locked' },
                        onChange: {
                          $invoke: 'weApp.spaces.setAgentModuleSetting',
                          args: [{ $: 'setting.group' }, { $: 'setting.key' }, { $: 'event.detail' }],
                        },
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
                            options: { $: 'setting.options' },
                            value: { $: 'setting.value' },
                            disabled: { $: 'setting.locked' },
                            onChange: {
                              $invoke: 'weApp.spaces.setAgentModuleSetting',
                              args: [{ $: 'setting.group' }, { $: 'setting.key' }, { $: 'event.detail' }],
                            },
                          },
                        },
                        else: {
                          type: 'we-input',
                          props: {
                            size: 'sm',
                            value: { $: 'setting.value' },
                            disabled: { $: 'setting.locked' },
                            onInput: {
                              $invoke: 'weApp.spaces.setAgentModuleSetting',
                              args: [{ $: 'setting.group' }, { $: 'setting.key' }, { $: 'event.detail' }],
                            },
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/**
 * The modules of one surface, under their own heading.
 *
 * Split by `surface` because the three kinds are decided about differently, and one list had to
 * state all three caveats at once over rows where each applied to only some of them — "a community
 * still decides which of them it runs" is true of chrome and of nothing else. Grouped, each sentence
 * sits with the modules it is actually about.
 *
 * `surface` is derived by the host from what a module contributes (see `moduleSurface`), so a new
 * module lands in the right group without declaring one, and without this file changing.
 */
function moduleGroup(title: string, blurb: string, surface: string, control: SchemaNode): SchemaNode {
  const items = expr`filter(weApp.spaces.moduleInstallSettings, { surface: ${surface} })`;
  return {
    type: '$if',
    props: {
      // A deployment need not ship all three kinds — a seed declaring no embedded apps would
      // otherwise render a heading and a paragraph over nothing.
      condition: expr`count(${items})`,
      then: {
        type: 'Column',
        props: { gap: 'related' },
        children: [
          { type: 'we-text', props: { variant: 'label' }, children: [title] },
          { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: [blurb] },
          {
            type: 'Column',
            props: { gap: 'related' },
            children: [{ type: '$each', props: { items, as: 'mod' }, children: [moduleRow(control)] }],
          },
        ],
      },
    },
  };
}

const moduleSwitch: SchemaNode = {
  type: 'we-switch',
  props: {
    checked: { $: 'mod.installed' },
    onChange: { $invoke: 'weApp.spaces.setModuleInstalled', args: [{ $: 'mod.id' }, { $: 'event.detail' }] },
  },
};

const modulesSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'region' },
  children: [
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'puzzle-piece', size: '500' } },
            { type: 'we-text', props: { variant: 'heading-sm' }, children: ['Modules'] },
          ],
        },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: ['Which feature modules you want available to you. Your own choice, and it applies everywhere.'],
        },
      ],
    },
    moduleGroup(
      'Embedded apps',
      'Whole applications, running alongside your spaces rather than inside one. Turning one off takes it out of the app switcher.',
      'app',
      moduleSwitch,
    ),
    moduleGroup(
      'Space modules',
      'Panels and buttons that appear inside a space. A community still decides which of these it runs in theirs, in that space\u2019s settings.',
      'chrome',
      moduleSwitch,
    ),

    // No switch here — see `moduleSurface`. A capability module has no chrome of its own, so "off"
    // could only mean withdrawing a component from whatever template mounts it, which is not
    // something to offer before templates can declare what they need. A tag rather than the sentence
    // that used to sit in the switch's place: in that position a sentence reads as a state anyway,
    // and the reason belongs in the blurb above, where it is a reason. `we-tag` also matches how the
    // templates and themes lists on this page mark a row that is not the user's to change.
    moduleGroup(
      'Template components',
      'These supply pieces that templates build with, and have no chrome of their own. They stay on \u2014 a template that mounts one would break without it, and a template that has no use for one never loads it.',
      'capability',
      { type: 'we-tag', props: {}, children: ['Always on'] },
    ),
    agentModuleSettingsSection,
  ],
};

/**
 * The two ways a space gets into the list above, as a pair.
 *
 * They were a primary button and, under it, a labelled input with a Join beside it — two different
 * shapes for two halves of one question, and the second of them a second copy of a form the sidebar
 * now also needs. Both are dialogs held by the shell, so both are buttons here and there is one
 * join form in the app rather than two that can drift.
 *
 * Joining is `secondary`: creating is the thing somebody arrives at this page to do, and an address
 * you were sent is more often pasted from the sidebar, which is where it is now offered.
 */
const spaceActions: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', wrap: true },
  children: [
    {
      type: 'we-button',
      props: {
        text: 'Create New Space',
        variant: 'solid',
        height: '40px',
        onClick: { $invoke: 'shell.openCreateSpace' },
      },
    },
    {
      type: 'we-button',
      props: {
        text: 'Join a Space',
        variant: 'soft',
        height: '40px',
        onClick: { $invoke: 'shell.openJoinSpace' },
      },
    },
  ],
};

/**
 * Which microphone and camera calls use, out of a call.
 *
 * The same chooser the call bar's More menu opens, placed inline — one `$part`, so there is one
 * device picker in the app rather than two that can drift. The call module owns it because the call
 * module owns the devices; this screen is a second door onto it.
 *
 * Out of a call is the harder half and the reason this exists rather than only the in-call sheet:
 * nothing is captured here, so the machine will not say what its hardware is called until it has
 * been asked for a device once. The part handles that itself — it offers to ask — which is why this
 * section is three lines and not thirty.
 */
const deviceSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Camera & microphone'] },
    {
      type: 'we-text',
      props: { variant: 'body', color: 'text-muted' },
      children: ['What calls capture with on this computer. Remembered here, and not carried to your other devices.'],
    },
    {
      type: 'Card',
      props: { bg: 'surface' },
      children: [{ type: '$part', props: { id: 'call.deviceSettings' } }],
    },
  ],
};

/**
 * Settings on a phone: the list of its pages, then the page chosen, with a way back.
 *
 * Below `sm` there is no room for the nav beside the page, and a strip of entries scrolling sideways
 * across the top hid most of them and grouped none — a person looking for Devices had to know to
 * swipe for it. So the two take turns: the list is the whole of Settings until something in it is
 * chosen, and then the page is, under a header with Back. From `sm` up nothing here applies and the
 * nav sits beside the page as it always did.
 *
 * Measured against the overlay's own surface, not the window, so a desktop window narrowed by a
 * docked panel gets the same answer for the same room.
 */
const PHONE = "surface.tier == 'base'";

/**
 * A page is open rather than the list: one was chosen, or Settings opened on one (a link into
 * `/ai`, the page somebody was on last time). `/` is both the list and Profile, so choosing Profile
 * is what says the page is wanted rather than the list.
 */
const PAGE_OPEN = "(local.settingsPage || navigation.currentPath != '/')";

/** On a phone, with a page open — the list is put away. */
const SETTINGS_PHONE_PAGE = `${PHONE} && ${PAGE_OPEN}`;
/** On a phone, with the list showing — the page is put away. */
const SETTINGS_PHONE_LIST = `${PHONE} && !${PAGE_OPEN}`;

/**
 * The header of a page on a phone: Back to the list. The page's own heading, right under it, says
 * which page this is.
 *
 * Back is a real button and takes focus as the page arrives (`autofocus`), because the entry that
 * was pressed has just gone from the screen, and focus with it. And Back gives it back: the list
 * returns with focus on the entry that opened the page (`settingsFrom`), or on the first entry where
 * Settings opened on a page directly — see `navItem`.
 */
const phonePageHeader: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', width: '100%', minWidth: '0' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        autofocus: true,
        onClick: [
          // Opened on a page directly, nothing in the list opened it: the first entry, which is Profile.
          { $setLocal: 'settingsFrom', value: { $: "local.settingsFrom == '' ? '/' : local.settingsFrom" } },
          { $setLocal: 'settingsPage', value: false },
          { $invoke: 'navigation.navigate', args: ['/'] },
        ],
      },
      children: [
        { type: 'we-icon', props: { name: 'caret-left' } },
        { type: 'we-text', children: ['Back'] },
      ],
    },
  ],
};

/**
 * One entry in the left-hand nav.
 *
 * `secondary` when it is the open page, `ghost` otherwise — the DS convention for a selected item,
 * and it brings hover, focus and keyboard activation without hand-rolling any of them.
 */
function navItem(label: string, icon: string, path: string): SchemaNode {
  // Matched on the first path segment, not the whole path, so a page with sub-routes keeps its nav
  // entry lit — `/spaces/space` is still Spaces & data. Exact equality left the nav with nothing
  // selected there, which reads as having navigated out of settings altogether.
  const selected = path === '/' ? "navigation.currentPath == '/'" : `navigation.segments[0] == '${path.slice(1)}'`;
  return {
    type: 'we-button',
    props: {
      // Not on a phone's list, which is only seen with no page open: Back goes to '/', so Profile
      // would be lit every time the list came back.
      variant: { $: `!(${PHONE}) && (${selected}) ? 'soft' : 'ghost'` },
      /*
        Focus back on the entry that opened the page, as Back brings the list back. The list is put
        away rather than unmounted, so this is the same button as before, and it takes focus by its
        `autofocus` turning on (`we-button`). Nothing is focused when Settings first opens on the
        list: `settingsFrom` is empty until something is chosen.
      */
      autofocus: { $: `${SETTINGS_PHONE_LIST} && local.settingsFrom == '${path}'` },
      // A full-width row: in the column beside the page from `sm` up, in the list on a phone.
      width: '100%',
      // A wrapped label grows the entry instead of clipping under a tall line height; the md height
      // stays as the least it is.
      height: 'auto',
      minHeight: 'calc(var(--we-component-height-md) + var(--we-theme-control-height-offset, 0px))',
      ax: 'start',
      // On a phone, choosing it opens the page in place of the list — see `PAGE_OPEN`.
      onClick: [
        { $setLocal: 'settingsFrom', value: path },
        { $setLocal: 'settingsPage', value: true },
        { $invoke: 'navigation.navigate', args: [path] },
      ],
    },
    children: [
      { type: 'we-icon', props: { name: icon } },
      // Never wider than the pill: a long label wraps onto a second line rather than spilling out of
      // it, and rather than being cut ("Camera & micr…" says nothing).
      { type: 'we-text', props: { minWidth: '0', whiteSpace: 'normal', textAlign: 'start' }, children: [label] },
    ],
  };
}

/**
 * A heading over a run of nav entries.
 *
 * A row that wraps with every entry the full width, which is a column under its heading — the same
 * on a phone's list as beside the page from `sm` up. See the nav in `settingsTemplate`.
 */
function navGroup(label: string, items: SchemaNode[]): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'tight', wrap: true, width: '100%' },
    children: [
      {
        type: 'we-text',
        props: {
          variant: 'footnote',
          color: 'text-muted',
          px: 'item',
          /* pinned: no family: label top inset */ pt: '300',
          width: '100%',
        },
        children: [label],
      },
      ...items,
    ],
  };
}

/**
 * The one switch every developer affordance is gated on.
 *
 * ## Why this page gates on `devFeatures` and the switch reads `devTools`
 *
 * They are deliberately different stores' worth of question, and using one for both breaks the
 * page: gate the nav entry on `devTools` and turning the switch off removes the page holding the
 * switch, so there is no way back short of clearing site data. The *build* decides whether this
 * page exists; the *switch* decides what the rest of the app shows. That asymmetry is the whole
 * design — see `devToolsEnabled`, where the build flag is the ceiling.
 *
 * A switch rather than a console incantation because the loop this supports is look-compare-restore,
 * and a step that needs a remembered `localStorage` key is one people do once and then leave in
 * whichever position they left it.
 */
const developerSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Developer'] },
    developerSwitch(
      'Show developer tools',
      [
        'On, this build shows its developer affordances — the schema test pages, render logging. Off, it looks like a shipped app, which is the point: it is how you check what a user actually sees without building for production.',
        'This page is only ever here in a development build. A shipped app has none of it.',
      ],
      'devTools',
    ),
    /*
      Off until turned on, unlike the switch above: each of these puts people on screen who are not
      there. Gated on `devTools`, so the switch above still puts everything away.
    */
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.session.devTools' },
        then: {
          type: 'Column',
          props: { gap: 'peers' },
          children: [
            developerSwitch(
              'Test people',
              [
                'On, a call offers fake participants and fake cursors, and a weighed canvas offers pretend people. For testing layouts and answers without other people.',
              ],
              'testPeople',
            ),
            mockPeopleControl(),
          ],
        },
      },
    },
  ],
};

/**
 * Mock people, local to this device: add four at a time, remove them all. They stand on sidebar rows
 * (changing every few seconds, folded sections included), show as faces on the cards of the records
 * they stand on, and move a pointer over the canvas on screen. Shown with the Test people switch, which
 * also hides them when off.
 */
function mockPeopleControl(): SchemaNode {
  return {
    type: 'Row',
    props: {
      ay: 'center',
      ax: 'between',
      gap: 'peers',
      p: '300',
      bg: 'surface',
      r: '300',
      border: '1px solid border',
    },
    children: [
      {
        type: 'Column',
        props: { gap: 'tight', flex: '1' },
        children: [
          { type: 'we-text', props: { variant: 'label' }, children: ['Mock people'] },
          {
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-faint' },
            children: [
              'Fake people who walk the sidebar and the canvas, to see presence without anyone else here. Local to this device: nothing is sent to anyone.',
            ],
          },
        ],
      },
      {
        type: 'we-text',
        props: { variant: 'label', color: 'text-muted' },
        children: [{ type: 'we-number', props: { value: { $: 'modules.live.mockPeopleCount' } } }],
      },
      {
        type: 'we-button',
        props: { size: 'sm', variant: 'outline', onClick: { $invoke: 'modules.live.addMockPeople' } },
        children: ['Add 4'],
      },
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'ghost',
          disabled: { $: '!modules.live.mockPeopleCount' },
          onClick: { $invoke: 'modules.live.removeMockPeople' },
        },
        children: ['Remove all'],
      },
    ],
  };
}

/** One labelled switch on the Developer page, bound to a `weApp.session` member and its setter. */
function developerSwitch(label: string, notes: string[], member: 'devTools' | 'testPeople'): SchemaNode {
  const setter = member === 'devTools' ? 'setDevTools' : 'setTestPeople';
  return {
    type: 'Row',
    props: {
      ay: 'center',
      ax: 'between',
      gap: 'peers',
      p: '300',
      bg: 'surface',
      r: '300',
      border: '1px solid border',
    },
    children: [
      {
        type: 'Column',
        props: { gap: 'tight', flex: '1' },
        children: [
          { type: 'we-text', props: { variant: 'label' }, children: [label] },
          ...notes.map((note) => ({
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-faint' },
            children: [note],
          })),
        ],
      },
      {
        type: 'we-switch',
        props: {
          // The switch's accessible name: the visible label beside it is a separate node.
          label,
          checked: { $: `weApp.session.${member}` },
          // Positive-phrased, so the switch's own value passes straight through — `$not` around it
          // would resolve at render time and send a constant.
          onChange: { $invoke: `weApp.session.${setter}`, args: [{ $: 'event.detail' }] },
        },
      },
    ],
  };
}

/** A page's own column. Every route renders one, so they share spacing without repeating it. */
function page(children: SchemaNode[]): SchemaNode {
  return { type: 'Column', props: { gap: '600', width: '100%' }, children };
}

/**
 * What each settings page holds: its sections, and the local state they need. Shared by the two
 * places that draw them — the Settings page (`settingsTemplate`, which an app places) and WE's
 * settings panel (`appSettingsPanel`), which groups them differently — so no setting is defined twice.
 */
export interface SettingsPage {
  sections: SchemaNode[];
  $localState?: SchemaNode['$localState'];
}

export const settingsPages = {
  profile: { sections: [profilePage] },
  security: { sections: [securityPage] },
  keyLog: { sections: [keyLogPage] },
  plan: { sections: [planPage] },
  // The platform's pages: they draw nothing unless the seed names a platform (`platformApi`).
  billing: { sections: [billingPage] },
  executor: { sections: [executorPage] },
  coasys: { $localState: platformAccountLocalState, sections: [coasysAccountPage] },
  devices: { sections: [devicesPage] },
  thisDevice: {
    // What runs underneath sits behind This device's Advanced switch: network, languages and logs
    // are what someone opens when the data layer misbehaves, and noise the rest of the time.
    $localState: {
      ...networkLocalState,
      ...loggingLocalState,
      ...executorSettingsLocalState,
      ...languagesLocalState,
    },
    sections: [
      thisDevicePage([
        runtimeError,
        executorSupport,
        trustedAgents,
        peerNetwork,
        logging,
        executorSettings,
        languagesSection,
      ]),
    ],
  },
  hosting: { $localState: hostingLocalState, sections: [hostingSection] },
  connections: { sections: [runtimeError, connectedApps] },
  // How things look — and only that. What you run is its own page, below.
  appearance: { sections: [themeScopeSection, themesSection, displaySection] },
  // What the person hears about, everywhere; each space turns itself down from its own panel.
  notifications: { sections: [notificationsPage] },
  // What you run: the app around every space, the apps you installed, and the templates spaces
  // are drawn with. A question apart from how they look, and from the spaces themselves.
  apps: { sections: [appSection, appsSection, templatesSection, templateUpdatesSection] },
  spaces: {
    sections: [
      spacesListSection,
      spaceActions,
      // Below the spaces themselves: it is about all of this data at once, and it is the one
      // control here that writes a file rather than changing what is on screen.
      backup,
      recordUpgradeSection,
      advancedDatasetsSection,
    ],
  },
  // Settings for one space, keyed by the row that was clicked rather than by where the agent is
  // standing — see `spaceSettingsPage`.
  space: { sections: [spaceSettingsPage] },
  modules: { sections: [modulesSection] },
  camera: { sections: [deviceSection] },
  ai: { sections: [modelAdminError, aiSection] },
  languages: { $localState: languagesLocalState, sections: [runtimeError, languagesSection] },
  network: {
    $localState: { ...networkLocalState, ...loggingLocalState, ...executorSettingsLocalState },
    sections: [runtimeError, executorSupport, trustedAgents, peerNetwork, logging, executorSettings],
  },
  developer: { sections: [developerSection] },
} satisfies Record<string, SettingsPage>;

/** A page at `path`, in Settings' frame. */
function at(path: string, p: SettingsPage): RouteSchema {
  return { path, ...(p.$localState ? { $localState: p.$localState } : {}), ...page(p.sections) };
}

/**
 * Settings, as a set of pages rather than one scroll.
 *
 * `routes` sits on the root because the router only reads it there — the `$routes` outlet below can
 * be nested as deeply as it likes. The router itself is the shell's own `MemoryRouter`, injected as
 * `routeStore` for shell views, so none of this touches the browser URL or the app's navigation.
 *
 * The page was ~1,400 lines in one column, and the launcher surfaces still to be ported are larger
 * again. Splitting first means that content arrives into a frame rather than being moved twice.
 */
export const settingsTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Settings', description: 'Account settings', icon: 'gear' },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome', ax: 'center' },
  // Every route below declares whatever local state it needs. A route is rendered by `buildRoutes`
  // as its own `RenderSchema` call with a fresh context — so it is not a descendant of this node at
  // render time, whatever the schema tree looks like, and state declared here would never reach it.
  routes: [
    // Account — who you are and how you get in.
    at('/', settingsPages.profile),
    at('/security', settingsPages.security),
    at('/security/key-log', settingsPages.keyLog),
    at('/plan', settingsPages.plan),
    at('/billing', settingsPages.billing),
    at('/executor', settingsPages.executor),
    at('/coasys', settingsPages.coasys),
    // Devices and access — what acts as you.
    at('/devices', settingsPages.devices),
    at('/devices/this', settingsPages.thisDevice),
    at('/hosting', settingsPages.hosting),
    at('/connections', settingsPages.connections),
    // This app — how it looks and what it does here.
    at('/appearance', settingsPages.appearance),
    at('/notifications', settingsPages.notifications),
    at('/apps', settingsPages.apps),
    at('/spaces', settingsPages.spaces),
    at('/spaces/space', settingsPages.space),
    at('/modules', settingsPages.modules),
    at('/camera', settingsPages.camera),
    at('/ai', settingsPages.ai),
    // The pages these used to have, kept so a link into them still lands somewhere: their sections
    // now sit behind This device's Advanced switch.
    at('/languages', settingsPages.languages),
    at('/network', settingsPages.network),
    // No `$if` on the route itself: its nav entry is already gated, and a production build resolves
    // the switch to false whatever it is set to, so the page is inert rather than dangerous if
    // somebody navigates to it directly.
    at('/developer', settingsPages.developer),
    // Anything else lands on Profile rather than an empty frame.
    at('*', settingsPages.profile),
  ],
  children: [
    {
      type: 'Column',
      props: {
        /* pinned: no family: narrower than the gutter on a phone */ px: '300',
        /* pinned: no family: page body vertical inset */ py: '500',
        gap: '600',
        maxWidth: '960px',
        width: '100%',
        smUpProps: { px: 'gutter', py: '800' },
      },
      // Whether a page was chosen from a phone's list — see `PAGE_OPEN`. Here rather than on the
      // root, which is a route's ancestor in the schema and not at render time; the nav, the header
      // and the page's column are all under this one.
      // And which entry opened it, so Back can put focus back on it — see `phonePageHeader`.
      $localState: {
        settingsPage: { type: 'boolean', initial: false },
        settingsFrom: { type: 'string', initial: '' },
      },
      children: [
        // "Settings" over the list, and beside the page from `sm` up; a phone's page has its own.
        { ...pageHeader, props: { ...pageHeader.props, display: { $: `${SETTINGS_PHONE_PAGE} ? 'none' : 'flex'` } } },
        { type: '$if', props: { condition: { $: SETTINGS_PHONE_PAGE }, then: phonePageHeader } },
        /*
          The nav beside the page from `sm` up, and on a phone in its place — see `PHONE`.

          It was always beside it, with a 200px nav, and inside a 332px overlay that left the page a
          column a few letters wide — "Devices" broke one letter to a line. Then a strip across the
          top that scrolled sideways, which hid most of the entries and grouped none. Now a phone
          shows the list, grouped as it is beside the page, and the page in its place once chosen.

          Rows that wrap rather than a direction that flips, because a layout component's direction
          is its type and no tier can change it. The row wraps, so a nav as wide as the row puts the
          page on the line under it; from `sm` the nav is 200px and the page shares its line, as it
          always did. The nav is a row too, wrapping with every entry the full width, which is a
          column drawn by the line breaks. The list and the page are put away with `display`, not an
          `$if`, so nothing remounts as a phone goes between them or a window crosses `sm`, and the
          page's own state survives both.
        */
        {
          type: 'Row',
          props: { gap: '600', width: '100%', ay: 'start', wrap: true },
          children: [
            {
              type: 'Row',
              props: {
                gap: 'tight',
                width: '100%',
                wrap: true,
                display: { $: `${SETTINGS_PHONE_PAGE} ? 'none' : 'flex'` },
                /*
                  Sticky, so the nav stays in view as a long page scrolls. Set here and not in
                  `smUpProps`, which does not carry `position` or `top`: the first try there left
                  the nav scrolling away. Beside the page it is shorter than the row it sits in, so
                  it has room to stick; on a phone's list it is the whole row and cannot move.
                */
                position: 'sticky',
                top: '500',
                // Never taller than the window, and scrolls inside itself, so the lower entries
                // stay reachable on a short window.
                maxHeight: 'calc(100vh - 24px)',
                overflowY: 'auto',
                smUpProps: {
                  gap: 'peers',
                  width: '200px',
                  minWidth: '200px',
                },
              },
              children: [
                navGroup('Account', [
                  navItem('Profile', 'user', '/'),
                  navItem('Security', 'shield-check', '/security'),
                  navItem('Plan & usage', 'credit-card', '/plan'),
                  // Only with a platform in the seed (`platformApi`).
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.platform.enabled' },
                      then: navItem('Billing', 'receipt', '/billing'),
                    },
                  },
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.platform.enabled' },
                      then: navItem('Hosted executor', 'cloud', '/executor'),
                    },
                  },
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.platform.enabled' },
                      then: navItem('Coasys account', 'identification-card', '/coasys'),
                    },
                  },
                ]),
                navGroup('Devices and access', [
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.runtime.canManageHosting' },
                      then: navItem('Hosting', 'hard-drives', '/hosting'),
                    },
                  },
                  navItem('Devices', 'devices', '/devices'),
                  /*
                    The models the backend on this device runs — language and transcription — which
                    every app connected to it uses; so beside Devices, not under This app.
                    Feature-detected, as before.
                  */
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.ai.canManageAi' },
                      then: navItem('AI models', 'sparkle', '/ai'),
                    },
                  },
                  // Feature-detected: a backend that administers no apps has nothing to show here.
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.runtime.canManageApps' },
                      then: navItem('Connections', 'plugs-connected', '/connections'),
                    },
                  },
                ]),
                navGroup('This app', [
                  // How it looks, what it is drawn with, what it can do — then what you keep.
                  navItem('Appearance', 'palette', '/appearance'),
                  // Where the app has Activity, which is what there is to hear about.
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'weApp.activity.available' },
                      then: navItem('Notifications', 'bell', '/notifications'),
                    },
                  },
                  navItem('Apps & templates', 'app-window', '/apps'),
                  navItem('Modules', 'squares-four', '/modules'),
                  navItem('Spaces & data', 'stack', '/spaces'),
                  /*
                    Only where calls are installed, which is what makes the entry honest: microphones
                    and cameras are for calling with, and a deployment without the module would be
                    offering a screen about hardware it never touches. `modules.call` resolves to
                    nothing where it is absent, so the entry simply is not there.
                  */
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'modules.call' },
                      then: navItem('Camera & microphone', 'video-camera', '/camera'),
                    },
                  },
                  {
                    type: '$if',
                    props: {
                      // `devFeatures`, NOT `devTools` — see `developerSection`. Gating the way to
                      // the switch on the switch would make turning it off a one-way door.
                      condition: { $: 'weApp.session.devFeatures' },
                      then: navItem('Developer', 'flask', '/developer'),
                    },
                  },
                ]),
                // An action rather than a page, set apart at the foot of the nav — see `logOutAction`.
                {
                  type: 'Column',
                  props: {
                    /* pinned: no family: space above a divider */ pt: '300',
                    borderTop: '1px solid border',
                    width: '100%',
                  },
                  children: [changeHostAction, logOutAction],
                },
              ],
            },
            // `minWidth: '0'`: a flex child is at least as wide as its widest content, so without it
            // one long line (an executor log line) widened every settings page past the window.
            {
              type: 'Column',
              props: {
                flex: '1',
                gap: '600',
                minWidth: '0',
                // Put away while a phone shows the list: `/` is Profile as well as the list.
                display: { $: `${SETTINGS_PHONE_LIST} ? 'none' : 'flex'` },
              },
              children: [{ type: '$routes' }],
            },
          ],
        },
      ],
    },
  ],
};
