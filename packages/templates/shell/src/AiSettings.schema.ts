import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { adminSection, confirmModal, discardGuard, emptyNote } from '@we/template-kit';

/**
 * AI — the model servers the backend uses, the models on them, and the prompts apps have registered
 * against those models.
 *
 * The launcher's AI screen. Models are the backend's, not any one app's: whatever asks for a
 * language model gets whichever is default here, so on a host that bundles the executor this was
 * both the only place to configure one and unreachable.
 *
 * A model is a reference to a model a **server** serves (an Ollama, a llama-server, a speech server,
 * OpenAI, Anthropic). So the page has two lists and two forms: the servers, with their addresses,
 * keys and health; and the models, each naming its server and the id the server knows it by.
 *
 * Where the backend can install and run model servers itself (local AI), "This device" comes first:
 * the machine it found, the models and programs fitted to it, an install with its progress, and how
 * the servers run. Those servers are listed with the rest but are the backend's — edited and removed
 * only through "This device". Before anything is set up, the page asks which of three ways to go
 * (this device, a model server, or skip), the choice the launcher's onboarding offers.
 *
 * Both forms live in `modelAdminStore` rather than in `$localState`: their fields depend on each other
 * (the kind of model decides which servers fit, the server decides which models are listed), and a
 * schema can express that only as nested conditionals over state it cannot compute from. With the
 * form in the store, each input reads one field and writes one field.
 */

/** A footnote line. `color` is a role, or an expression choosing one. */
const footnote = (
  text: NonNullable<SchemaNode['children']>[number],
  color: string | { $: string } = 'text-muted',
): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color },
  children: [text],
});

/** An endpoint-form input: read one field, write one field. */
function endpointField(label: string, name: string, placeholder = ''): SchemaNode {
  return {
    type: 'we-form-field',
    props: { label },
    children: [
      {
        type: 'we-input',
        props: {
          placeholder,
          value: { $: `modelAdminStore.aiEndpointForm.${name}` },
          onInput: { $invoke: 'modelAdminStore.setAiEndpointField', args: [name, { $: 'event.detail' }] },
        },
      },
    ],
  };
}

/** The cancel and save row every form ends with, plus the error the page's own slot would hide. */
function formFooter(close: SchemaProp, save: string, complete: string): SchemaNode[] {
  return [
    {
      // The page's own error slot sits behind the modal, so a refused save or a failed model
      // listing would otherwise say nothing where the person is looking. Not held back while other
      // calls run: a pull can run for twenty minutes, and `run` clears the error as a call starts.
      type: '$if',
      props: {
        condition: { $: 'modelAdminStore.error' },
        then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'modelAdminStore.error' }] },
      },
    },
    {
      type: 'Row',
      props: { gap: '200', ax: 'end' },
      children: [
        // Guarded like the backdrop — one way out of the modal.
        { type: 'we-button', props: { text: 'Cancel', variant: 'soft', onClick: close } },
        {
          type: 'we-button',
          props: {
            text: 'Save',
            loading: { $: `'${save}' in modelAdminStore.pending` },
            disabled: { $: `!modelAdminStore.${complete}` },
            onClick: { $invoke: `modelAdminStore.${save}` },
          },
        },
      ],
    },
  ];
}

/**
 * The API key: typed to send, never shown back.
 *
 * The backend holds the key and answers only whether one is set, so the field is empty whenever the
 * form opens, and empty means "keep the one that is set". Removing it is a choice of its own rather
 * than clearing the field, which would otherwise be indistinguishable from not touching it. Masked,
 * which only stops it being read over a shoulder — the threat that applies to a settings page.
 */
const apiKeyField: SchemaNode = {
  type: 'we-form-field',
  props: {
    label: 'API key',
    error: { $: 'modelAdminStore.aiApiKeyError' },
    description: {
      $: "!modelAdminStore.aiEndpointForm.apiKeyStored ? 'Only a hosted service or a server started with one needs a key.' : modelAdminStore.aiEndpointForm.apiKey ? 'Replaces the key that is set when you save.' : modelAdminStore.aiEndpointForm.apiKeyRemoved ? 'The key that is set is removed when you save.' : 'A key is set. The node keeps it and never shows it — type a new one to replace it.'",
    },
  },
  children: [
    {
      type: 'Row',
      props: { gap: '200', ay: 'center' },
      children: [
        {
          type: 'we-input',
          props: {
            flex: '1',
            minWidth: '0',
            type: 'password',
            placeholder: {
              $: "modelAdminStore.aiEndpointForm.apiKeyStored ? 'Leave empty to keep the key that is set' : 'None'",
            },
            value: { $: 'modelAdminStore.aiEndpointForm.apiKey' },
            onInput: { $invoke: 'modelAdminStore.setAiEndpointField', args: ['apiKey', { $: 'event.detail' }] },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.aiEndpointForm.apiKeyStored && !modelAdminStore.aiEndpointForm.apiKey' },
            then: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                text: { $: "modelAdminStore.aiEndpointForm.apiKeyRemoved ? 'Keep key' : 'Remove key'" },
                onClick: {
                  $invoke: 'modelAdminStore.setAiEndpointField',
                  args: ['apiKeyRemoved', { $: '!modelAdminStore.aiEndpointForm.apiKeyRemoved' }],
                },
              },
            },
          },
        },
      ],
    },
  ],
};

/*
  The endpoint form holds an address and a key somebody pasted in, neither of which is anywhere
  else — so a click on the backdrop must not throw away a credential. Compared against a snapshot
  taken when the form opened, so opening a server to look at it and closing again asks nothing.
*/
const endpointGuard = discardGuard({
  dirty: { $: 'modelAdminStore.aiEndpointFormDirty' },
  close: { $invoke: 'modelAdminStore.closeAiEndpointForm' },
  title: 'Discard these settings?',
  body: 'The changes you have made to this server will be lost.',
});

const endpointForm: SchemaNode = {
  type: 'we-modal',
  props: { size: 'md', close: endpointGuard.close },
  $localState: endpointGuard.localState,
  children: [
    {
      type: 'Column',
      props: { gap: '400', width: '100%' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-md' },
          children: [{ $: "modelAdminStore.aiEndpointForm.id ? 'Edit model server' : 'Add a model server'" }],
        },
        {
          type: 'we-form-field',
          props: { label: 'Server' },
          children: [
            {
              type: 'we-select',
              props: {
                value: { $: 'modelAdminStore.aiEndpointForm.service' },
                options: { $: 'modelAdminStore.aiServiceOptions' },
                onChange: { $invoke: 'modelAdminStore.setAiService', args: [{ $: 'event.detail' }] },
              },
            },
          ],
        },
        // Editable whatever the service: a local server is as often on another port as on its default.
        endpointField('Address', 'baseUrl', 'http://127.0.0.1:8080'),
        apiKeyField,
        /*
          Only Ollama reads it. Empty by default, because the right number depends on the machine
          running the model rather than on the model, and an empty field leaves the server's own
          default in place.
        */
        {
          type: '$if',
          props: {
            condition: { $: "modelAdminStore.aiEndpointForm.kind == 'ollama'" },
            then: {
              type: 'we-form-field',
              props: {
                label: 'Context limit',
                error: { $: 'modelAdminStore.aiMaxContextError' },
                description:
                  'The most tokens of context to load a model with — a limit, not a request. Ollama reserves memory for the whole window up front, so a model advertising a long one can spill off a small graphics card onto the CPU and answer several times slower. Leave empty for the default.',
              },
              children: [
                {
                  type: 'we-input',
                  props: {
                    type: 'number',
                    min: '1',
                    step: '1024',
                    placeholder: 'e.g. 32768',
                    value: { $: 'modelAdminStore.aiEndpointForm.maxContext' },
                    onInput: {
                      $invoke: 'modelAdminStore.setAiEndpointField',
                      args: ['maxContext', { $: 'event.detail' }],
                    },
                  },
                },
              ],
            },
          },
        },
        endpointField('Name', 'name', 'Named after the server when left empty'),
        ...formFooter(endpointGuard.close, 'saveAiEndpoint', 'aiEndpointFormComplete'),
      ],
    },
    endpointGuard.node,
  ],
};

const modelGuard = discardGuard({
  dirty: { $: 'modelAdminStore.aiFormDirty' },
  close: { $invoke: 'modelAdminStore.closeAiForm' },
  title: 'Discard these settings?',
  body: 'The changes you have made to this model will be lost.',
});

const modelForm: SchemaNode = {
  type: 'we-modal',
  props: { size: 'md', close: modelGuard.close },
  $localState: modelGuard.localState,
  children: [
    {
      type: 'Column',
      props: { gap: '400', width: '100%' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-md' },
          children: [{ $: "modelAdminStore.aiForm.id ? 'Edit model' : 'Add a model'" }],
        },
        {
          type: 'we-form-field',
          props: { label: 'Used for' },
          children: [
            {
              type: 'we-select',
              props: {
                value: { $: 'modelAdminStore.aiForm.kind' },
                options: [
                  { label: 'Language model', value: 'llm' },
                  { label: 'Embeddings', value: 'embedding' },
                  { label: 'Transcription', value: 'transcription' },
                  { label: 'Speech', value: 'speech' },
                ],
                onChange: { $invoke: 'modelAdminStore.setAiFormField', args: ['kind', { $: 'event.detail' }] },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: {
            label: 'Server',
            description: {
              $: "count(modelAdminStore.aiEndpointOptions) ? '' : 'No added server can serve this. Add one under Model servers first.'",
            },
          },
          children: [
            {
              type: 'we-select',
              props: {
                value: { $: 'modelAdminStore.aiForm.endpointId' },
                placeholder: 'Choose a server',
                options: { $: 'modelAdminStore.aiEndpointOptions' },
                disabled: { $: '!count(modelAdminStore.aiEndpointOptions)' },
                onChange: { $invoke: 'modelAdminStore.setAiFormField', args: ['endpointId', { $: 'event.detail' }] },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: {
            label: 'Model',
            // What the server knows the model by. Listed once the server has answered, and typed
            // where it has not — a model an Ollama does not have yet can be named and downloaded.
            description: {
              $: "modelAdminStore.aiDiscoveredModelHint ? modelAdminStore.aiDiscoveredModelHint : modelAdminStore.aiRecommendedModel ? `Recommended: ${modelAdminStore.aiRecommendedModel}` : ''",
            },
          },
          children: [
            {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                {
                  type: 'Combobox',
                  props: {
                    flex: '1',
                    minWidth: '0',
                    value: { $: 'modelAdminStore.aiForm.remoteModel' },
                    placeholder: 'e.g. qwen3:8b',
                    options: { $: 'modelAdminStore.aiDiscoveredModelOptions' },
                    onChange: { $invoke: 'modelAdminStore.setAiFormField', args: ['remoteModel', { $: 'arg' }] },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'modelAdminStore.canDiscoverAiModels && modelAdminStore.aiForm.endpointId' },
                    then: {
                      type: 'we-tooltip',
                      props: { content: 'Ask the server again which models it has' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'ghost',
                            loading: { $: "'discoverAiModels' in modelAdminStore.pending" },
                            onClick: { $invoke: 'modelAdminStore.discoverAiModels' },
                          },
                          children: [{ type: 'we-icon', props: { name: 'arrows-clockwise' } }],
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
        /*
          A model the server does not have yet, on a server that can fetch its own. The download is
          the server's, so it is offered here rather than as a way of adding the model: saving one
          the server does not have works too, and its status says so.
        */
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.aiPullText' },
            then: {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
                footnote({ $: 'modelAdminStore.aiPullText' }),
              ],
            },
            else: {
              type: '$if',
              props: {
                condition: { $: 'modelAdminStore.aiCanPull' },
                then: {
                  type: 'Row',
                  props: { gap: '300', ay: 'center', wrap: true },
                  children: [
                    footnote('The server does not have this model yet.'),
                    {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'soft',
                        text: 'Download it to the server',
                        onClick: { $invoke: 'modelAdminStore.pullAiModel' },
                      },
                      children: [{ type: 'we-icon', props: { name: 'download-simple' } }],
                    },
                  ],
                },
              },
            },
          },
        },
        {
          type: 'we-form-field',
          props: { label: 'Name' },
          children: [
            {
              type: 'we-input',
              props: {
                placeholder: 'The model’s id when left empty',
                value: { $: 'modelAdminStore.aiForm.name' },
                onInput: { $invoke: 'modelAdminStore.setAiFormField', args: ['name', { $: 'event.detail' }] },
              },
            },
          ],
        },
        ...formFooter(modelGuard.close, 'saveAiModel', 'aiFormComplete'),
      ],
    },
    modelGuard.node,
  ],
};

/**
 * Edit and remove, for whoever may change the node's AI. `also` narrows it further — a server local
 * AI runs is the backend's, not one to edit or remove here.
 */
function rowActions(edit: string, remove: string, id: string, also = ''): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: also ? `modelAdminStore.canConfigureAi && ${also}` : 'modelAdminStore.canConfigureAi' },
      then: {
        type: 'Row',
        props: { gap: '200', ay: 'center' },
        children: [
          {
            type: 'we-button',
            props: { variant: 'ghost', size: 'sm', onClick: { $invoke: edit, args: [{ $: id }] } },
            children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }],
          },
          {
            type: 'we-button',
            props: { variant: 'ghost', size: 'sm', onClick: { $invoke: remove, args: [{ $: id }] } },
            children: [{ type: 'we-icon', props: { name: 'trash' } }],
          },
        ],
      },
    },
  };
}

const endpointCard: SchemaNode = {
  type: 'Column',
  props: { gap: '200', bg: 'surface', r: '300', px: '300', py: '300' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'endpoint.name' }] },
            { type: 'we-badge', props: { size: 'xs' }, children: [{ $: 'endpoint.kindLabel' }] },
          ],
        },
        rowActions(
          'modelAdminStore.editAiEndpoint',
          'modelAdminStore.removeAiEndpoint',
          'endpoint.id',
          'endpoint.editable',
        ),
      ],
    },
    // Its address is a port the backend chose and may change at the next start: what it is matters more.
    footnote({
      $: "endpoint.managed ? 'Run by local AI on this device. Start, stop or remove it under This device.' : endpoint.baseUrl",
    }),
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        {
          type: 'we-icon',
          props: {
            name: { $: "endpoint.healthy ? 'check-circle' : 'warning'" },
            size: 'sm',
            color: { $: "endpoint.healthy ? 'success-text' : 'warning-text'" },
          },
        },
        footnote({ $: 'endpoint.healthText' }, { $: "endpoint.healthy ? 'text-muted' : 'warning-text'" }),
        {
          type: '$if',
          props: {
            condition: { $: 'endpoint.modelCount' },
            then: footnote({
              $: "`· ${endpoint.modelCount} ${plural(endpoint.modelCount, 'model', 'models')} use it`",
            }),
          },
        },
      ],
    },
  ],
};

const detectedRow: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', ax: 'between', bg: 'surface', r: '300', px: '300', py: '200' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'found.label' }] },
        footnote({ $: 'found.detail' }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'modelAdminStore.canConfigureAi' },
        then: {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            text: 'Add',
            loading: { $: "'addDetectedEndpoint' in modelAdminStore.pending" },
            onClick: { $invoke: 'modelAdminStore.addDetectedEndpoint', args: [{ $: 'found.baseUrl' }] },
          },
          children: [{ type: 'we-icon', props: { name: 'plus' } }],
        },
      },
    },
  ],
};

const endpointsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modelAdminStore.canManageAiEndpoints' },
    then: adminSection({
      title: 'Model servers',
      icon: 'hard-drives',
      refresh: 'modelAdminStore.loadAiModels',
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'count(modelAdminStore.aiEndpoints)' },
            then: {
              type: 'Column',
              props: { gap: '200' },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'modelAdminStore.aiEndpoints' }, as: 'endpoint' },
                  children: [endpointCard],
                },
              ],
            },
            else: emptyNote('No model server is added. Every model runs on one.'),
          },
        },
        // Servers already running beside the node, one press from use.
        {
          type: '$if',
          props: {
            condition: { $: 'count(modelAdminStore.aiDetectedEndpoints)' },
            then: {
              type: 'Column',
              props: { gap: '200' },
              children: [
                { type: 'we-text', props: { variant: 'overline', color: 'text-muted' }, children: ['On this machine'] },
                {
                  type: '$each',
                  props: { items: { $: 'modelAdminStore.aiDetectedEndpoints' }, as: 'found' },
                  children: [detectedRow],
                },
              ],
            },
            // Nothing added and nothing running: where to get a server is the next thing to know.
            else: {
              type: '$if',
              props: {
                condition: { $: '!count(modelAdminStore.aiEndpoints) && count(modelAdminStore.aiInstallLinks)' },
                then: {
                  type: 'Row',
                  props: { gap: '200', ay: 'center', wrap: true },
                  children: [
                    footnote('No model server is running on the node’s machine. Install one, then look again:'),
                    {
                      type: '$each',
                      props: { items: { $: 'modelAdminStore.aiInstallLinks' }, as: 'link' },
                      children: [
                        {
                          type: 'we-link',
                          props: { href: { $: 'link.url' }, target: '_blank' },
                          children: [{ $: 'link.label' }],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.canConfigureAi' },
            then: {
              type: 'Row',
              props: { gap: '200' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    text: 'Add a server',
                    size: 'sm',
                    variant: 'soft',
                    onClick: { $invoke: 'modelAdminStore.newAiEndpoint' },
                  },
                  children: [{ type: 'we-icon', props: { name: 'plus' } }],
                },
                {
                  type: 'we-button',
                  props: {
                    text: 'Look on this machine',
                    size: 'sm',
                    variant: 'ghost',
                    loading: { $: "'detectAiEndpoints' in modelAdminStore.pending" },
                    onClick: { $invoke: 'modelAdminStore.detectAiEndpoints' },
                  },
                  children: [{ type: 'we-icon', props: { name: 'magnifying-glass' } }],
                },
              ],
            },
          },
        },
      ],
    }),
  },
};

const modelCard: SchemaNode = {
  type: 'Column',
  props: { gap: '200', bg: 'surface', r: '300', px: '300', py: '300' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'model.name' }] },
            {
              type: '$if',
              props: {
                condition: { $: 'model.isDefault' },
                then: { type: 'we-badge', props: { tone: 'accent', size: 'xs' }, children: ['Default'] },
              },
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            // Changing the models is the node operator's, listing them is not. A guest on somebody
            // else's node reads this page; these would return a capability error.
            {
              type: '$if',
              props: {
                condition: { $: 'modelAdminStore.canConfigureAi && !model.isDefault' },
                then: {
                  type: 'we-button',
                  props: {
                    text: 'Make default',
                    variant: 'ghost',
                    size: 'sm',
                    onClick: { $invoke: 'modelAdminStore.setDefaultAiModel', args: [{ $: 'model.id' }] },
                  },
                },
              },
            },
            rowActions('modelAdminStore.editAiModel', 'modelAdminStore.removeAiModel', 'model.id'),
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        footnote({ $: 'model.kindLabel' }),
        {
          type: '$if',
          props: {
            condition: { $: 'model.endpointName' },
            then: footnote({ $: '`· ${model.endpointName}`' }),
          },
        },
        footnote('·'),
        { type: 'we-text', props: { variant: 'footnote' }, children: [{ $: 'model.remoteModel' }] },
      ],
    },
    // Where it stands is its server's answer: ready, downloading, missing, or the server down.
    footnote({ $: 'model.statusText' }, { $: "model.ready ? 'text-muted' : 'warning-text'" }),
  ],
};

const taskCard: SchemaNode = {
  type: 'Column',
  props: { gap: '100', bg: 'surface', r: '300', px: '300', py: '200' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', ax: 'between' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'task.name' }] },
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.canConfigureAi' },
            then: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                onClick: { $invoke: 'modelAdminStore.removeAiTask', args: [{ $: 'task.id' }] },
              },
              children: [{ type: 'we-icon', props: { name: 'trash' } }],
            },
          },
        },
      ],
    },
    // Prompts run to hundreds of lines. Scrolling one in place beats either truncating it — the
    // interesting part is rarely the first line — or letting one task push the rest off the page.
    {
      type: 'we-scroll-area',
      props: { maxHeight: '120px' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted', whiteSpace: 'pre-wrap' },
          children: [{ $: 'task.systemPrompt' }],
        },
      ],
    },
  ],
};

// ── This device ─────────────────────────────────────────────────────────────────

/** Nothing is set up yet: no server, and local AI not installed. When Settings offers the choice. */
const UNSET = '!modelAdminStore.localAi.installed && !count(modelAdminStore.aiEndpoints)';

/**
 * One of the three ways to get AI, as a card that is chosen by pressing it. A bare button around a
 * card rather than an outlined button: a button's variants have a fixed control height, and a card
 * holding an icon, a title and two lines of text overflows it.
 */
function setupChoice(value: string, icon: string, title: string, text: string): SchemaNode {
  // Offered only where this connection can act on it — see `modelAdminStore.aiSetupOptions`.
  return {
    type: '$if',
    props: {
      condition: { $: `'${value}' in modelAdminStore.aiSetupOptions` },
      then: setupCard(value, icon, title, text),
    },
  };
}

function setupCard(value: string, icon: string, title: string, text: string): SchemaNode {
  const chosen = `local.aiSetup == '${value}'`;
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      flex: '1 1 200px',
      minWidth: '0',
      ay: 'stretch',
      onClick: { $setLocal: 'aiSetup', value },
    },
    children: [
      {
        type: 'Column',
        props: {
          gap: '200',
          p: '400',
          ax: 'start',
          width: '100%',
          height: '100%',
          r: 'surface',
          bg: { $: `${chosen} ? 'accent-soft' : 'surface'` },
          border: { $: `${chosen} ? '1px solid accent-border' : '1px solid border'` },
          hoverProps: { borderColor: 'border-hover' },
        },
        children: [
          {
            type: 'we-icon',
            props: { name: icon, size: 'lg', color: { $: `${chosen} ? 'accent-text' : 'text-muted'` } },
          },
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: [title] },
          {
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-muted', textAlign: 'left' },
            children: [text],
          },
        ],
      },
    ],
  };
}

/** What the choice is about: a heading and the sentence under it. Drawn larger on a first run. */
export function aiSetupHeading(variant: 'settings' | 'step'): SchemaNode {
  return {
    type: 'Column',
    props: { gap: variant === 'step' ? '200' : '100' },
    children: [
      variant === 'step'
        ? { type: 'we-text', props: { variant: 'heading-md', tag: 'h2' }, children: ['Set up AI'] }
        : { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Set up AI'] },
      variant === 'step'
        ? {
            type: 'we-text',
            props: { color: 'text-muted' },
            children: [
              'Nothing answers prompts or transcribes yet. Choose where the models run. You can change this later in Settings.',
            ],
          }
        : footnote('Nothing answers prompts or transcribes yet. Choose where the models run.'),
    ],
  };
}

const setupChooser = (choosing: string, heading: boolean): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: choosing },
    then: {
      type: 'Column',
      props: { gap: '300' },
      children: [
        ...(heading ? [aiSetupHeading('settings')] : []),
        {
          type: 'Row',
          props: { gap: '300', wrap: true },
          children: [
            setupChoice(
              'local',
              'cpu',
              'This device',
              'Recommended. Models fitted to this computer run on it, and nothing leaves it.',
            ),
            setupChoice(
              'server',
              'hard-drives',
              'A model server',
              'One on this computer (Ollama, llama-server, a speech server) or an API such as OpenAI, with your key.',
            ),
            setupChoice('skip', 'x', 'Skip', 'No AI for now. Come back here when you want it.'),
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: "local.aiSetup == 'skip'" },
            then: emptyNote('No AI for now. Apps asking for a model will have nothing to use until one is set up.'),
          },
        },
      ],
    },
  },
});

const planRow: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', ax: 'between' },
  children: [
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', minWidth: '0' },
          children: [
            { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: [{ $: 'item.label' }] },
            { type: 'we-text', props: { truncate: true }, children: [{ $: 'item.name' }] },
          ],
        },
        // A model's licence and memory: part of what an install agrees to.
        { type: '$if', props: { condition: { $: 'item.detail' }, then: footnote({ $: 'item.detail' }) } },
      ],
    },
    footnote({ $: 'item.sizeText' }, { $: "item.done ? 'success-text' : 'text-muted'" }),
  ],
};

const runtimeRow: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center' },
  children: [
    {
      type: 'we-icon',
      props: {
        name: {
          $: "runtime.tone == 'success' ? 'check-circle' : runtime.tone == 'idle' ? 'pause-circle' : 'warning'",
        },
        size: 'sm',
        color: {
          $: "runtime.tone == 'success' ? 'success-text' : runtime.tone == 'idle' ? 'text-muted' : 'warning-text'",
        },
      },
    },
    {
      type: 'Column',
      props: { gap: '0', minWidth: '0' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'runtime.label' }] },
        footnote({ $: 'runtime.stateText' }, { $: "runtime.tone == 'warning' ? 'warning-text' : 'text-muted'" }),
      ],
    },
  ],
};

/** A list of sentences in one colour, or nothing. */
function lines(items: string, color: string | { $: string } = 'text-muted'): SchemaNode {
  return {
    type: '$each',
    props: { items: { $: items }, as: 'line' },
    children: [footnote({ $: 'line' }, color)],
  };
}

/** Install, or "Install the rest" once part of the plan is in: the label says which. */
const installButton: SchemaNode = {
  type: 'we-button',
  props: {
    text: { $: 'modelAdminStore.localAi.installLabel' },
    size: 'sm',
    disabled: { $: '!modelAdminStore.localAi.canInstall' },
    loading: { $: 'modelAdminStore.localAi.installing' },
    onClick: { $invoke: 'modelAdminStore.installLocalAi' },
  },
  children: [{ type: 'we-icon', props: { name: 'download' } }],
};

/*
  Install, Start, Stop and Remove are the operator's: the executor refuses them to a grant, whatever
  it holds, and WE web connects with one. A connection that is not the operator still reads the
  machine and the plan, and is told in one line who can act on them rather than shown buttons that
  answer 403.
*/
const localActions: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modelAdminStore.canConfigureLocalAi' },
    else: footnote('Set up local AI in the ADAM launcher on this node, or ask its operator.'),
    then: {
      type: 'Row',
      props: { gap: '200', ay: 'center', wrap: true },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.localAi.installed' },
            // A failed server is offered both: Start tries it again, Stop lets it go.
            then: {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: 'modelAdminStore.localAi.anyRunning' },
                    then: {
                      type: 'we-button',
                      props: {
                        text: 'Stop',
                        size: 'sm',
                        variant: 'soft',
                        loading: { $: "'stopLocalAi' in modelAdminStore.pending" },
                        // An install stops and starts the servers itself.
                        disabled: { $: 'modelAdminStore.localAi.installing' },
                        onClick: { $invoke: 'modelAdminStore.stopLocalAi' },
                      },
                      children: [{ type: 'we-icon', props: { name: 'stop' } }],
                    },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'modelAdminStore.localAi.canStart' },
                    then: {
                      type: 'we-button',
                      props: {
                        text: 'Start',
                        size: 'sm',
                        loading: { $: "'startLocalAi' in modelAdminStore.pending" },
                        disabled: { $: 'modelAdminStore.localAi.installing' },
                        onClick: { $invoke: 'modelAdminStore.startLocalAi' },
                      },
                      children: [{ type: 'we-icon', props: { name: 'play' } }],
                    },
                  },
                },
              ],
            },
            else: installButton,
          },
        },
        /*
          Part of the plan installed — an install of some kinds — is still `installed`. The rest is one
          more install away (an install naming no kinds fetches the whole plan), so it is offered here
          rather than only after a Remove.
        */
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.localAi.installed && modelAdminStore.localAi.incomplete' },
            then: installButton,
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'modelAdminStore.localAi.installed && !modelAdminStore.localAi.installing' },
            then: {
              type: 'we-button',
              props: {
                text: 'Remove',
                size: 'sm',
                variant: 'ghost',
                tone: 'danger',
                // Each removal starts with the files kept: the last one's choice is not this one's.
                onClick: [
                  { $setLocal: 'removeLocalFiles', value: false },
                  { $setLocal: 'confirmRemoveLocal', value: true },
                ],
              },
              children: [{ type: 'we-icon', props: { name: 'trash' } }],
            },
          },
        },
      ],
    },
  },
};

const removeLocalModal: SchemaNode = confirmModal({
  open: { $: 'local.confirmRemoveLocal' },
  close: { $setLocal: 'confirmRemoveLocal', value: false },
  title: 'Remove local AI?',
  body: 'Its model servers stop, and its models are no longer the defaults. Apps asking for a model will use another one if there is one.',
  children: [
    {
      type: 'we-checkbox',
      // The visible text is the slot; `label` only names the control for assistive technology.
      props: {
        checked: { $: 'local.removeLocalFiles' },
        onChange: { $setLocal: 'removeLocalFiles', value: { $: 'event.detail' } },
      },
      children: ['Also delete the downloaded models and programs'],
    },
    footnote(
      'Kept, they are not downloaded again if you install local AI later. Other agents on this computer can use the same files: deleted, they download them again.',
    ),
  ],
  confirmLabel: 'Remove',
  confirm: { $invoke: 'modelAdminStore.removeLocalAi', args: [{ $: 'local.removeLocalFiles' }] },
  busy: { $: "'removeLocalAi' in modelAdminStore.pending" },
});

const localSection = (shown: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: shown },
    then: {
      type: 'Column',
      $localState: {
        confirmRemoveLocal: { type: 'boolean', initial: false },
        removeLocalFiles: { type: 'boolean', initial: false },
      },
      children: [
        adminSection({
          title: 'This device',
          icon: 'cpu',
          refresh: 'modelAdminStore.loadLocalAi',
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'modelAdminStore.localAi.loaded' },
                then: {
                  type: 'Column',
                  props: { gap: '300' },
                  children: [
                    // The machine: what the plan below is fitted to.
                    {
                      type: 'Column',
                      props: { gap: '100', bg: 'surface', r: '300', px: '300', py: '300' },
                      children: [
                        {
                          type: 'we-text',
                          props: { variant: 'label' },
                          children: [{ $: 'modelAdminStore.localAi.device' }],
                        },
                        lines('modelAdminStore.localAi.gpus'),
                        footnote({ $: 'modelAdminStore.localAi.compute' }),
                        footnote({ $: 'modelAdminStore.localAi.budget' }),
                        lines('modelAdminStore.localAi.notes', 'text-faint'),
                      ],
                    },
                    // What an install brings, and whether it fits.
                    {
                      type: 'Column',
                      props: { gap: '200', bg: 'surface', r: '300', px: '300', py: '300' },
                      children: [
                        {
                          type: '$each',
                          props: { items: { $: 'modelAdminStore.localAi.items' }, as: 'item' },
                          children: [planRow],
                        },
                        lines('modelAdminStore.localAi.planNotes', 'text-muted'),
                        lines('modelAdminStore.localAi.unavailable', 'warning-text'),
                        lines('modelAdminStore.localAi.reasons', {
                          $: "modelAdminStore.localAi.fits ? 'text-muted' : 'danger-text'",
                        }),
                        {
                          type: 'we-text',
                          props: {
                            variant: 'label',
                            color: { $: "modelAdminStore.localAi.fits ? 'text' : 'danger-text'" },
                          },
                          children: [{ $: 'modelAdminStore.localAi.summary' }],
                        },
                        {
                          type: '$if',
                          props: {
                            // Said before the rest of a partial install too: it is the same install.
                            condition: {
                              $: '!modelAdminStore.localAi.installed || modelAdminStore.localAi.incomplete',
                            },
                            then: footnote(
                              'An install cannot be cancelled, and it continues if you close Settings. When it is installed, the model servers start each time the node starts.',
                            ),
                          },
                        },
                      ],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'modelAdminStore.localAi.progress' },
                        then: {
                          type: 'Column',
                          props: { gap: '200' },
                          children: [
                            {
                              type: 'we-progress-bar',
                              props: {
                                value: { $: 'modelAdminStore.localAi.progress.percent' },
                                max: 100,
                                size: 'sm',
                                tone: { $: "modelAdminStore.localAi.progress.failed ? 'danger' : 'accent'" },
                              },
                            },
                            footnote(
                              { $: 'modelAdminStore.localAi.progress.text' },
                              { $: "modelAdminStore.localAi.progress.failed ? 'danger-text' : 'text-muted'" },
                            ),
                          ],
                        },
                      },
                    },
                    // How it runs, once it is installed.
                    {
                      type: '$if',
                      props: {
                        condition: {
                          $: 'modelAdminStore.localAi.installed && count(modelAdminStore.localAi.runtimes)',
                        },
                        then: {
                          type: 'Column',
                          props: { gap: '200' },
                          children: [
                            {
                              type: '$each',
                              props: { items: { $: 'modelAdminStore.localAi.runtimes' }, as: 'runtime' },
                              children: [runtimeRow],
                            },
                          ],
                        },
                      },
                    },
                    localActions,
                  ],
                },
                else: footnote('Checking this device…'),
              },
            },
          ],
        }),
        // The operator's, as the button that opens it is: never mounted where Remove could not work.
        { type: '$if', props: { condition: { $: 'modelAdminStore.canConfigureLocalAi' }, then: removeLocalModal } },
      ],
    },
  },
});

/**
 * "Set up AI": the choice between this device, a model server and nothing for now, and what each
 * choice opens — the device and its plan, or the servers. One fragment for the two places that ask
 * the question: the AI settings, and a first run's AI step (`aiSetupStep` in the sign-in screen).
 *
 * Reads and writes `local.aiSetup`, which the place rendering it declares: which choice is shown.
 * `settled` says when everything is shown whatever the choice says — in Settings, once anything is
 * set up; never on a first run, where the choice is the point of the step. `heading` draws the
 * choice's own heading; the step draws a larger one above it instead (`aiSetupHeading('step')`).
 */
export function aiSetupFlow(settled: string, heading = true): SchemaNode[] {
  const choosing = `!(${settled}) && count(modelAdminStore.aiSetupOptions) > 1`;
  return [
    setupChooser(choosing, heading),
    localSection(`modelAdminStore.canUseLocalAi && ((${settled}) || local.aiSetup == 'local')`),
    // The model servers, unless the choice went another way.
    { type: '$if', props: { condition: { $: `!(${choosing}) || local.aiSetup == 'server'` }, then: endpointsSection } },
  ];
}

/** The models, each with what it is for and the server that serves it, and a way to add one. */
/**
 * The AI sections' own error slot: every model-admin action routes through it, as every runtime action
 * routes through `runtimeError`. A page carrying an AI section carries this one; a refused install or
 * a server that would not answer says so here, and not on the runtime's line.
 */
export const modelAdminError: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modelAdminStore.error' },
    then: {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [{ $: 'modelAdminStore.error' }],
    },
  },
};

export const aiModelsSection: SchemaNode = adminSection({
  title: 'Models',
  icon: 'sparkle',
  refresh: 'modelAdminStore.loadAiModels',
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'count(modelAdminStore.aiModels)' },
        then: {
          type: 'Column',
          props: { gap: '200' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'modelAdminStore.aiModels' }, as: 'model' },
              children: [modelCard],
            },
          ],
        },
        else: emptyNote(
          'No models are configured. Apps asking for one will have nothing to use. Models that once ran inside the node itself are no longer supported and were removed on purpose: every model now runs on a server.',
        ),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'modelAdminStore.canConfigureAi' },
        then: {
          type: 'Row',
          children: [
            {
              type: 'we-button',
              props: {
                text: 'Add a model',
                size: 'sm',
                variant: 'soft',
                // A model names a server, so with none to name there is nothing to add yet.
                disabled: { $: 'modelAdminStore.canManageAiEndpoints && !count(modelAdminStore.aiEndpoints)' },
                onClick: { $invoke: 'modelAdminStore.newAiModel' },
              },
              children: [{ type: 'we-icon', props: { name: 'plus' } }],
            },
          ],
        },
      },
    },
  ],
});

/** The model form and the server form, each while it is open. Place once, beside the sections. */
export const aiForms: SchemaNode[] = [
  { type: '$if', props: { condition: { $: 'modelAdminStore.aiForm' }, then: modelForm } },
  { type: '$if', props: { condition: { $: 'modelAdminStore.aiEndpointForm' }, then: endpointForm } },
];

export const aiSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modelAdminStore.canManageAi' },
    then: {
      type: 'Column',
      props: { gap: '600' },
      $localState: {
        // Which of the three ways to get AI the reader is looking at. Kept on the device, since it
        // is a preference about this page rather than anything a link should carry.
        aiSetup: { type: 'string', initial: 'local', persist: 'settings.aiSetup' },
      },
      children: [
        ...aiSetupFlow(`!(${UNSET})`),
        aiModelsSection,

        adminSection({
          title: 'Tasks',
          icon: 'list-checks',
          refresh: 'modelAdminStore.loadAiTasks',
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'count(modelAdminStore.aiTasks)' },
                then: {
                  type: 'Column',
                  props: { gap: '200' },
                  children: [
                    {
                      type: '$each',
                      props: { items: { $: 'modelAdminStore.aiTasks' }, as: 'task' },
                      children: [taskCard],
                    },
                  ],
                },
                else: emptyNote('No app has registered a prompt yet.'),
              },
            },
          ],
        }),

        ...aiForms,
      ],
    },
  },
};
