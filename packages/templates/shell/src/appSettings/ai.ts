/**
 * AI & connections: the models this node's apps use, where they run, and the apps that act as you.
 *
 * WE's own drawing of what Settings' AI and Connections pages read and change (`weApp.ai`,
 * `weApp.runtime.authorizedApps`). The models and connections are drawn here as the panel's rows;
 * setting up where models run (this computer's own server, or others by address or key) is
 * behaviour-heavy, so its pieces are placed as they are, inside a card of this panel.
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import { aiForms, aiSetupFlow, modelAdminError } from '../AiSettings.schema.ts';
import { runtimeError } from '../RuntimeSettings.schema.ts';
import { panelCard, pill, tileIcon, words } from '../spaces/panelParts.ts';
import { settingRow, smallButton, statusBadge, usageMeter, weArea, when } from './parts.ts';

/** A ghost button holding only a glyph, named for whoever cannot see it. */
function iconButton(icon: string, label: string, onClick: SchemaProp): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: label, placement: 'top' },
    children: [
      {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', label, onClick, flexShrink: '0' },
        children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }],
      },
    ],
  };
}

/** Reload a list, spinning while it does. */
function refreshButton(action: string, pending: string, label: string): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: label, placement: 'top' },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'ghost',
          size: 'sm',
          label,
          flexShrink: '0',
          onClick: { $invoke: action },
          loading: { $: pending },
        },
        children: [{ type: 'we-icon', props: { name: 'arrows-clockwise', size: 'xs' } }],
      },
    ],
  };
}

const showIf = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise ? { else: otherwise } : {}) },
});

const muted = (text: Content): SchemaNode =>
  words([text], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' });

// ── Models ──────────────────────────────────────────────────────────────────

const MODELS = 'weApp.ai.aiModels';

/** Nothing is set up yet: no server, and local AI not installed. As Settings' AI page asks it. */
const UNSET = '!weApp.ai.localAi.installed && !count(weApp.ai.aiEndpoints)';

/** The model every app gets unless it asks for another, chosen from the list. */
const CHAT = `${MODELS}.filter(m, m.kind == 'llm')`;

const defaultRow: SchemaNode = settingRow('Default for writing and search', {
  sub: 'The chat model an app gets when it asks for one.',
  divided: false,
  end: {
    type: 'we-select',
    props: {
      size: 'sm',
      label: 'Default model',
      options: { $: `${CHAT}.map(m, { label: m.name, value: m.id })` },
      value: { $: `first(${CHAT}.filter(m, m.isDefault)).id ?? ''` },
      disabled: { $: '!weApp.ai.canConfigureAi' },
      onChange: { $invoke: 'weApp.ai.setDefaultAiModel', args: [{ $: 'event.detail' }] },
    },
  },
});

/** One model: what it is, the server serving it, and where it stands: ready, downloading, missing. */
const modelRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    wrap: true,
    width: '100%',
    minWidth: '0',
    py: 'item',
    borderTop: '1px solid border',
  },
  children: [
    tileIcon(
      {
        $: "model.kind == 'transcription' || model.kind == 'speech' ? 'waveform' : model.kind == 'embedding' ? 'magnifying-glass' : 'sparkle'",
      },
      { $: "model.ready ? 'accent' : ''" },
      'sm',
    ),
    {
      type: 'Column',
      props: { gap: '0', flex: '1 1 12rem', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true, minWidth: '0' },
          children: [
            words([{ $: 'model.name' }], { fontSize: '200', fontWeight: 'medium' }),
            showIf('model.isDefault', pill('Default', { tone: 'accent' })),
          ],
        },
        muted({ $: "join([model.kindLabel, model.endpointName, model.remoteModel].filter(x, x), ' · ')" }),
        // Downloading: how far, as a bar. Anything else not ready says why, in the warning colour.
        showIf(
          "model.status.state == 'pulling'",
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center', width: '100%', pt: '100' },
            children: [
              {
                type: 'Column',
                props: { flex: '1', minWidth: '0' },
                children: [usageMeter({ $: 'model.status.progress ?? 0' }, 100, 'Downloaded')],
              },
              words([{ $: 'model.statusText' }], { fontSize: '100', color: 'accent-text', flexShrink: '0' }),
            ],
          },
          showIf('!model.ready', words([{ $: 'model.statusText' }], { fontSize: '100', color: 'warning-text' })),
        ),
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', flexShrink: '0' },
      children: [
        showIf('model.ready', statusBadge('Ready', 'success')),
        showIf('weApp.ai.canConfigureAi', {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            iconButton('pencil-simple', 'Edit this model', {
              $invoke: 'weApp.ai.editAiModel',
              args: [{ $: 'model.id' }],
            }),
            iconButton('trash', 'Remove this model', { $invoke: 'weApp.ai.removeAiModel', args: [{ $: 'model.id' }] }),
          ],
        }),
      ],
    },
  ],
};

const modelsCard: SchemaNode = panelCard({
  title: 'Models',
  sub: 'The models your apps use, and the server each runs on. Change the default and every app that asks follows.',
  action: {
    type: 'Row',
    props: { gap: 'related', ay: 'center', flexShrink: '0' },
    children: [
      refreshButton('weApp.ai.loadAiModels', "'loadAiModels' in weApp.ai.pending", 'Reload models'),
      showIf(
        'weApp.ai.canConfigureAi',
        smallButton('Add a model', { $invoke: 'weApp.ai.newAiModel' }, { icon: 'plus' }),
      ),
    ],
  },
  children: [
    showIf(
      `count(${MODELS})`,
      {
        type: 'Column',
        props: { gap: '0', width: '100%' },
        children: [
          showIf(`count(${CHAT})`, defaultRow),
          { type: '$each', props: { items: { $: MODELS }, as: 'model' }, children: [modelRow] },
        ],
      },
      muted(
        'No models are set up, so apps that ask for one have nothing to use. Set up where models run below, then add one.',
      ),
    ),
  ],
});

/** Where models run: this computer's own server, or others by their address or with a key. */
const whereCard: SchemaNode = panelCard({
  title: 'Where models run',
  sub: 'A server on this computer keeps your words here. A server elsewhere, or a service with your own key, is the fallback when a model cannot run here.',
  children: [
    {
      type: 'Column',
      props: { gap: 'group', width: '100%', pt: '100' },
      children: aiSetupFlow(`!(${UNSET})`),
    },
  ],
});

/** The prompts apps have registered against the models, one line each: they run to hundreds. */
const taskRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    width: '100%',
    minWidth: '0',
    py: 'item',
    borderTop: { $: "task.id != first(weApp.ai.aiTasks).id ? '1px solid border' : '0'" },
  },
  children: [
    tileIcon('list-checks', '', 'sm'),
    {
      type: 'Column',
      props: { gap: '0', flex: '1', minWidth: '0' },
      children: [
        words([{ $: 'task.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
        words([{ $: 'task.systemPrompt' }], { fontSize: '100', color: 'text-muted', truncate: true }),
      ],
    },
    showIf(
      'weApp.ai.canConfigureAi',
      iconButton('trash', 'Remove this prompt', { $invoke: 'weApp.ai.removeAiTask', args: [{ $: 'task.id' }] }),
    ),
  ],
};

const tasksCard: SchemaNode = panelCard({
  title: 'Prompts apps use',
  sub: 'What each app asks the model to do.',
  action: refreshButton('weApp.ai.loadAiTasks', "'loadAiTasks' in weApp.ai.pending", 'Reload prompts'),
  children: [
    showIf(
      'count(weApp.ai.aiTasks)',
      {
        type: 'Column',
        props: { gap: '0', width: '100%' },
        children: [{ type: '$each', props: { items: { $: 'weApp.ai.aiTasks' }, as: 'task' }, children: [taskRow] }],
      },
      muted('No app has registered a prompt yet.'),
    ),
  ],
});

// ── Connected apps ──────────────────────────────────────────────────────────

const APPS = 'weApp.runtime.authorizedApps';

/** One app holding credentials as you: who it is, where, what it may do, and cutting it off. */
const appRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'start',
    width: '100%',
    minWidth: '0',
    py: 'item',
    borderTop: { $: `app.id != first(${APPS}).id ? '1px solid border' : '0'` },
  },
  children: [
    showIf(
      'app.iconUrl',
      { type: 'we-avatar', props: { image: { $: 'app.iconUrl' }, size: 'sm' } },
      tileIcon('plugs-connected', 'purple', 'sm'),
    ),
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1 1 12rem', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            words([{ $: 'app.name' }], { fontSize: '200', fontWeight: 'medium' }),
            showIf('app.revoked', pill('Revoked', { tone: 'danger' })),
          ],
        },
        words([{ $: 'app.description ? `${app.description} · ${app.url}` : app.url' }], {
          fontSize: '100',
          color: 'text-muted',
          overflowWrap: 'anywhere',
        }),
        showIf('count(app.capabilities)', {
          type: 'Row',
          props: { gap: 'tight', wrap: true },
          children: [
            { type: '$each', props: { items: { $: 'app.capabilities' }, as: 'can' }, children: [pill({ $: 'can' })] },
          ],
        }),
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', flexShrink: '0' },
      children: [
        // Revoke while it holds a grant; removing is always there, so a stale entry clears without it.
        showIf(
          '!app.revoked',
          smallButton('Revoke', { $invoke: 'weApp.runtime.revokeApp', args: [{ $: 'app.id' }] }, { tone: 'danger' }),
        ),
        iconButton('trash', 'Remove', { $invoke: 'weApp.runtime.removeApp', args: [{ $: 'app.id' }] }),
      ],
    },
  ],
};

const connectionsCard: SchemaNode = panelCard({
  title: 'Connected apps',
  sub: 'Apps and agents that do things in your name. Each can do only what you allowed, and you can cut it off at any time.',
  action: refreshButton(
    'weApp.runtime.loadAuthorizedApps',
    "'loadAuthorizedApps' in weApp.runtime.pending",
    'Reload connected apps',
  ),
  children: [
    showIf(
      `count(${APPS})`,
      { type: '$each', props: { items: { $: APPS }, as: 'app' }, children: [appRow] },
      muted('No apps have been given access to your account.'),
    ),
  ],
});

export const aiArea: Omit<RouteSchema, 'path'> = weArea(
  [
    when('weApp.ai.canManageAi', {
      type: 'Column',
      props: { gap: 'group', width: '100%' },
      children: [modelAdminError, modelsCard, whereCard, tasksCard, ...aiForms],
    }),
    when('weApp.runtime.canManageApps', {
      type: 'Column',
      props: { gap: 'group', width: '100%' },
      children: [runtimeError, connectionsCard],
    }),
  ],
  {
    // Which of the three ways to get AI the reader is looking at, as Settings' AI page keeps it.
    aiSetup: { type: 'string', initial: 'local', persist: 'settings.aiSetup' },
  },
);
