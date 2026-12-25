import type { SchemaNode } from '@we/schema-shared';

/**
 * BundlePrompt — what an app you are about to install from a file brings, and what it will be able
 * to do.
 *
 * The template install prompt's counterpart one level up, and host chrome for the same reason: a
 * dialog vouching for an app must not be drawn by an app. Everything it shows was worked out from the
 * app's templates (`judgeBundle`), never taken from what the file says about itself — except who made
 * it, which is shown as a claim, beside the plain statement that nothing attests to a file.
 *
 * The four things a person is agreeing to, each in its own words, because each has its own
 * consequence: what the app will be able to do; which modules it turns on, as against which this
 * deployment does not have and nothing here can fix; the spaces it sets up — the kinds of record it
 * adds to each, which outlast the app — ticked one by one; and how it shows spaces.
 *
 * An update is compared with what the person agreed to for the version installed. What it asks for
 * beyond that comes first and on its own; what was agreed already is folded away under its own name,
 * so nothing reads as being added twice. A file the same as the one installed changes nothing, so the
 * prompt says that and asks only where to use it.
 */
const pending = 'weApp.bundles.pendingInstall';

const close = { $invoke: 'weApp.bundles.cancelInstall' };

/** A heading and a list of lines, absent when the list is empty. */
function listSection(heading: string, items: string, icon: string, iconColor: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${items})` },
      then: {
        type: 'Column',
        props: { gap: 'related' },
        children: [
          { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: [heading] },
          {
            type: '$each',
            props: { items: { $: items }, as: 'line' },
            children: [
              {
                type: 'Row',
                props: { gap: 'peers', ay: 'start' },
                children: [
                  { type: 'we-icon', props: { name: icon, color: iconColor } },
                  { type: 'we-text', props: { flex: '1' }, children: [{ $: 'line' }] },
                ],
              },
            ],
          },
        ],
      },
    },
  };
}

const capabilities: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', bg: 'surface', r: '400', p: '400' },
  children: [
    { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: ['This app will be able to:'] },
    {
      type: '$if',
      props: {
        condition: { $: `count(${pending}.capabilities)` },
        then: {
          type: '$each',
          props: { items: { $: `${pending}.capabilities` }, as: 'capability' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'start' },
              children: [
                { type: 'we-icon', props: { name: 'check', color: 'accent-text' } },
                { type: 'we-text', props: { flex: '1' }, children: [{ $: 'capability' }] },
              ],
            },
          ],
        },
        else: {
          type: 'we-text',
          props: { color: 'text-muted' },
          children: ['Nothing — it only draws what is already on screen.'],
        },
      },
    },
  ],
};

/**
 * Whether the ticked spaces are to open in it, for everyone. Its own tick rather than part of adding
 * it, because it is the larger thing to do to a space people already use: suggested for one nobody
 * has used yet, left off for one they have.
 */
const lookChoice: SchemaNode = {
  type: '$if',
  props: {
    condition: {
      $: 'weApp.bundles.pickerBringsLook && count(weApp.bundles.spaceChoices.filter(choice, choice.chosen))',
    },
    then: {
      type: 'Column',
      props: { gap: 'tight', /* pinned: no family: space above a checkbox group */ pt: '200' },
      children: [
        {
          type: 'we-checkbox',
          props: {
            label: 'Make this the look everyone sees',
            checked: { $: 'weApp.bundles.makeLook' },
            onChange: { $invoke: 'weApp.bundles.setMakeLook', args: [{ $: 'event.detail' }] },
          },
          children: ['Make this the look everyone sees'],
        },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [
            {
              $: "weApp.bundles.makeLook ? 'The space opens in it for everyone and shows only its pages. The pages it shows now are switched off, not removed: you can switch them back on in the space’s settings.' : 'It is added to the space and nothing else changes. You can make it the default later, in the space’s settings.'",
            },
          ],
        },
      ],
    },
  },
};

/**
 * Whether what the app's own new spaces start with is added too: its reactions, channels and topics,
 * which an app leans on and a space set up without them lacks. Named and counted, since it is written
 * for everyone, and only what the space does not have.
 */
const kitChoice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "weApp.bundles.kitAdds != ''" },
    then: {
      type: 'Column',
      props: { gap: 'tight', /* pinned: no family: space above a checkbox group */ pt: '200' },
      children: [
        {
          type: 'we-checkbox',
          props: {
            label: 'Also add what it starts with',
            checked: { $: 'weApp.bundles.addKit' },
            onChange: { $invoke: 'weApp.bundles.setAddKit', args: [{ $: 'event.detail' }] },
          },
          children: ['Also add what it starts with'],
        },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [
            { $: '`Adds ${weApp.bundles.kitAdds}, for everyone. Only what is missing: nothing there now changes.`' },
          ],
        },
      ],
    },
  },
};

/**
 * The spaces this agent runs, ticked to be set up for an app. Shared by the install prompt and the
 * Settings picker, which both read `bundleStore.spaceChoices` for whichever app they are about.
 * Only spaces this agent runs are listed: a space's record types and sections are its community's,
 * so nobody else's is offered.
 */
export function spaceChecklist(intro: SchemaNode['children'], { pack = false } = {}): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'related' },
    children: [
      { type: 'we-text', children: intro },
      {
        type: '$if',
        props: {
          condition: { $: 'count(weApp.bundles.spaceChoices)' },
          then: {
            type: 'Column',
            props: { gap: 'related', bg: 'surface', r: '400', p: '400' },
            children: [
              {
                type: '$each',
                props: { items: { $: 'weApp.bundles.spaceChoices' }, as: 'choice' },
                children: [
                  {
                    type: 'Row',
                    props: { gap: 'peers', ay: 'center' },
                    children: [
                      {
                        type: 'we-checkbox',
                        props: {
                          flex: '1',
                          label: { $: 'choice.name' },
                          checked: { $: "choice.chosen || (choice.done && choice.kit == '')" },
                          disabled: { $: "choice.done && choice.kit == ''" },
                          onChange: { $invoke: 'weApp.bundles.toggleSpace', args: [{ $: 'choice.id' }] },
                        },
                        // `label` names the control for a screen reader; what is seen is the slot.
                        children: [{ $: 'choice.name' }],
                      },
                      {
                        type: 'we-text',
                        props: { variant: 'footnote', color: 'text-muted' },
                        children: [
                          {
                            $: "choice.done ? (choice.kit == '' ? 'Already set up' : 'Set up, without all it starts with') : choice.here ? 'This space' : ''",
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          else: {
            type: 'we-text',
            props: { color: 'text-muted' },
            children: ['You do not run any spaces, so there are none to set up. Whoever runs one can, from Settings.'],
          },
        },
      },
      // A community pack brings no look, and its records are what was asked for rather than an extra.
      ...(pack ? [] : [lookChoice, kitChoice]),
    ],
  };
}

/** One answer to where it goes. */
const target = (value: string, label: string, detail: string): SchemaNode => ({
  type: 'we-radio',
  props: {
    name: 'install-to',
    value,
    label,
    checked: { $: `weApp.bundles.installTo == '${value}'` },
    disabled: { $: 'weApp.bundles.busy' },
    onChange: { $invoke: 'weApp.bundles.setInstallTo', args: [value] },
  },
  children: [
    {
      type: 'Column',
      props: { gap: '0' },
      children: [
        { type: 'we-text', children: [label] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [detail] },
      ],
    },
  ],
});

/**
 * Where it goes. Everything installed is kept in this person's library; what is asked is whether it
 * also goes into spaces they run, or starts a new one. Its record types and sections reach only the
 * spaces ticked.
 */
const spaces: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${pending}.needsSpace` },
    then: {
      type: 'Column',
      props: { gap: 'peers' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'label', color: 'text-muted' },
          children: ['Where do you want to use it?'],
        },
        {
          type: '$if',
          props: {
            condition: { $: `!${pending}.unchanged` },
            then: target('library', 'Just save it to my library', 'Only you have it. You can use it in a space later.'),
          },
        },
        target('space', 'Add it to a space', 'For everyone in the spaces you choose.'),
        {
          type: '$if',
          props: {
            condition: { $: `${pending}.startsSpace` },
            then: target(
              'new',
              'Start a new space from it',
              'You name the space next. It starts without sample content.',
            ),
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: "weApp.bundles.installTo == 'space'" },
            then: spaceChecklist([
              {
                $: `count(${pending}.recordTypes) ? \`It adds \${join(${pending}.recordTypes, ', ')} and its views to each space you tick, for everyone in it. They stay if you remove the app, because they hold what people make with it.\` : 'It adds its views to each space you tick, for everyone in it.'`,
              },
            ]),
          },
        },
      ],
    },
  },
};

/**
 * On an update, what this version asks for that the installed one was never agreed to — first, and on
 * its own, because a new power listed among everything already agreed reads as one more line of the
 * same. Or, when it asks for nothing new, that it changes the app and can do nothing more. Only drawn
 * where an agreement was kept: a first install, and an update of something installed before
 * agreements were, show the full list and nothing else.
 */
const newInVersion: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${pending}.newInVersion` },
    then: {
      type: '$if',
      props: {
        condition: {
          $: `count(${pending}.newInVersion.capabilities) || count(${pending}.newInVersion.modules) || count(${pending}.newInVersion.recordTypes)`,
        },
        then: {
          type: 'we-alert',
          props: { tone: 'warning' },
          children: [
            {
              type: 'Column',
              props: { gap: 'peers' },
              children: [
                {
                  type: 'Column',
                  props: { gap: 'tight' },
                  children: [
                    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['This version asks for more'] },
                    { type: 'we-text', children: ['You haven’t agreed to these for the version you have.'] },
                  ],
                },
                listSection('It will also be able to', `${pending}.newInVersion.capabilities`, 'plus', 'warning-text'),
                listSection('It also uses', `${pending}.newInVersion.modules`, 'puzzle-piece', 'warning-text'),
                listSection(
                  'It also brings kinds of record',
                  `${pending}.newInVersion.recordTypes`,
                  'shapes',
                  'warning-text',
                ),
              ],
            },
          ],
        },
        else: {
          type: 'we-text',
          children: [
            {
              $: `${pending}.updates == ${pending}.version ? 'This file has the same version number as the one you have, with different contents. It can do nothing the one you have could not.' : 'This version changes how the app looks and works. It can do nothing the one you have could not.'`,
            },
          ],
        },
      },
    },
  },
};

/** Modules this deployment does not have: a part of the app that will be empty, which nothing here fixes. */
const missingModules: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${pending}.modulesNotInBuild)` },
    then: {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        {
          type: 'we-text',
          children: [
            {
              $: `\`This deployment does not have \${join(${pending}.modulesNotInBuild, ', ')}, so the parts of the app that use it will be empty.\``,
            },
          ],
        },
      ],
    },
  },
};

/** That it leans on WE: it installs and works here, and would not on another host. */
const weOnly: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${pending}.weOnly` },
    then: {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-muted' },
      children: [{ $: `${pending}.weOnly` }],
    },
  },
};

/** References its tier does not grant: already inert, named so nobody is surprised a button is dead. */
const blocked: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${pending}.blocked)` },
    then: {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        {
          type: 'we-text',
          children: [
            {
              $: `\`Parts of this app ask for things it is not allowed to do, and will not work: \${join(${pending}.blocked, ', ')}\``,
            },
          ],
        },
      ],
    },
  },
};

/** What the app adds and what it will be able to do — the whole of what installing it agrees to. */
const consentList: SchemaNode = {
  type: 'Column',
  props: { gap: 'region' },
  children: [listSection('It adds', `${pending}.adds`, 'plus', 'text-muted'), capabilities],
};

/**
 * On an update with an agreement to compare against: what is new, then everything already agreed to,
 * folded. Folded rather than dropped, so it can still be checked; named for what it is, so it never
 * reads as something the update brings.
 */
const agreedAlready: SchemaNode = {
  type: 'Column',
  $localState: { agreedOpen: { type: 'boolean', initial: false } },
  props: { gap: 'peers' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        alignSelf: 'start',
        expanded: { $: 'local.agreedOpen' },
        onClick: { $toggleLocal: 'agreedOpen' },
      },
      children: [
        { type: 'we-icon', props: { name: { $: "local.agreedOpen ? 'caret-down' : 'caret-right'" } } },
        'What you already agreed to',
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.agreedOpen' },
        enterTransition: [
          { type: 'reveal', duration: 250 },
          { type: 'fade', duration: 180 },
        ],
        exitTransition: [
          { type: 'reveal', duration: 250 },
          { type: 'fade', duration: 180 },
        ],
        then: consentList,
      },
    },
  ],
};

/** The body of an install or an update: what it brings and what happens. */
const changes: SchemaNode = {
  type: 'Column',
  props: { gap: 'region' },
  children: [
    // First, since it is the one thing asked: at the end it sat below the fold, above the button.
    spaces,
    {
      type: '$if',
      props: {
        condition: { $: `${pending}.newInVersion` },
        then: { type: 'Column', props: { gap: 'region' }, children: [newInVersion, agreedAlready] },
        else: consentList,
      },
    },
    listSection('It turns on', `${pending}.modulesToTurnOn`, 'toggle-right', 'text-muted'),
    missingModules,
    weOnly,
    {
      type: '$if',
      props: {
        condition: { $: `${pending}.display == 'ours'` },
        then: {
          type: 'we-text',
          children: [
            'While it is the app you are in, every space opens in its own template, unless you chose one for that space yourself. Switching back to WE’s app puts every space back.',
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `${pending}.display == 'default'` },
        then: {
          type: 'we-text',
          children: [
            'While it is the app you are in, a space without a template of its own opens in this app’s. A space started from another template keeps it.',
          ],
        },
      },
    },
    blocked,
  ],
};

/** The same file as the one installed: nothing to agree to, and only the spaces it could go into to ask. */
const unchanged: SchemaNode = {
  type: 'Column',
  props: { gap: 'region' },
  children: [
    {
      type: 'we-text',
      children: [
        {
          $: `${pending}.needsSpace ? 'You have this version already, so there is nothing to install. You can still use it in a space.' : 'This file is the same as the one you installed, so installing it again would change nothing.'`,
        },
      ],
    },
    spaces,
  ],
};

/** Nothing would happen: adding it to a space, with no space ticked. */
const NOWHERE = `${pending}.needsSpace && weApp.bundles.installTo == 'space' && !count(weApp.bundles.spaceChoices.filter(choice, choice.chosen))`;

/** What the button does, said as it is: an install, an update, or only where an installed one goes. */
const CONFIRM_LABEL = `weApp.bundles.installTo == 'new' ? (${pending}.unchanged ? 'Name the space' : 'Install and name the space') : ${pending}.unchanged ? 'Add to space' : ${pending}.updates ? 'Update' : 'Install'`;

export const bundlePrompt: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: pending },
    then: {
      type: 'we-modal',
      props: { size: 'md', close },
      children: [
        {
          type: 'Row',
          slot: 'header',
          props: { gap: 'peers', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'shield-check', size: 'lg', color: 'accent-text' } },
            {
              type: 'we-text',
              props: { variant: 'heading-sm', tag: 'h2' },
              children: [
                {
                  $: `${pending}.unchanged ? \`\${${pending}.name} \${${pending}.version} is in your library\` : ${pending}.updates ? \`Update \${${pending}.name} to \${${pending}.version}?\` : \`Install \${${pending}.name}?\``,
                },
              ],
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: 'region' },
          children: [
            /*
              Provenance first: where it came from, whether a signature shows who made it, and what that
              earns it — the host's sentence, since only the host checked the signature.
            */
            {
              type: 'we-text',
              props: { color: 'text-muted' },
              children: [{ $: `${pending}.provenance` }],
            },
            { type: '$if', props: { condition: { $: `${pending}.unchanged` }, then: unchanged, else: changes } },
          ],
        },
        {
          type: 'Row',
          slot: 'footer',
          props: { ax: 'end', gap: 'related' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `${pending}.unchanged && !${pending}.needsSpace` },
                then: { type: 'we-button', props: { variant: 'soft', onClick: close }, children: ['Close'] },
                else: {
                  type: 'Row',
                  props: { gap: 'related' },
                  children: [
                    {
                      type: 'we-button',
                      props: { variant: 'ghost', disabled: { $: 'weApp.bundles.busy' }, onClick: close },
                      children: ['Cancel'],
                    },
                    {
                      type: 'we-button',
                      props: {
                        variant: 'solid',
                        loading: { $: 'weApp.bundles.busy' },
                        disabled: { $: `weApp.bundles.busy || (${NOWHERE})` },
                        onClick: { $invoke: 'weApp.bundles.confirmInstall' },
                      },
                      children: [{ $: CONFIRM_LABEL }],
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
  },
};
