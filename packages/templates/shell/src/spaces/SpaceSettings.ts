import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr } from '@we/schema-shared';
import { attributeRow, FLOWS_LOCALS, workflowsPage } from '@we/template-kit';

import { onSpace } from './onSpace.ts';
import { spaceDefaultsSection } from './SpaceDefaults.ts';
import { spacePeopleSection } from './SpacePeople.ts';
import { spaceStatusSection } from './SpaceStatus.ts';
import { spaceViewsSection } from './SpaceViews.ts';
import { spaceVocabularySection } from './SpaceVocabulary.ts';

/**
 * Settings for one space — one set of controls, rendered in two places.
 *
 * ## Two hosts, and why neither can be dropped
 *
 * The **panel** (`SpaceSettingsPanel.schema.ts`) configures the space you are standing in, docked
 * beside it like any module's panel. That is what the chrome rail's gear opens, and it is the common
 * case: you are in a space, you want to change something about it, and the app should not disappear
 * while you do. It also follows you — the body is keyed on the current dataset, so walking to another
 * space re-points the panel rather than closing it.
 *
 * The **page**, reached from a row in the spaces list, configures a space you are *not* in. That is
 * not the same act and cannot be folded into the panel: `navigateToSpace` closes the settings
 * overlay, so a surface bound to where you are standing could only ever configure that one place,
 * and only for as long as you stayed. Setting up several spaces in one sitting needs the list.
 *
 * Both render {@link spaceSettingsBody}, so there is one definition rather than two that drift —
 * which is the whole of what the old "one page, two doors" rule was protecting. What differs is
 * only which space they name and what chrome sits above it.
 *
 * The one place they genuinely diverge is vocabulary, and the divergence is real rather than
 * accidental: signals, relationships and models are read from the *open* dataset, so from the page
 * they are unreachable for any row but the current one and the section says so. In the panel that
 * branch never fires, because the panel is always about the space that is open.
 *
 * ## Why tabs
 *
 * Flat, this is nine cards and some two thousand lines of vocabulary below them, which is a long
 * scroll on a page and an unusable one in a 440px panel. The tabs are by *subject*, because that is
 * what somebody arriving has in mind ("where do I turn a module off").
 *
 * The audience question — "who else sees this change?" — was what the three flat groups answered,
 * and it is not abandoned: it moves inside the tabs, as the same `groupHeading` rules on the two
 * that mix (Appearance and Features) and an {@link audienceNote} on the two that do not. Losing it
 * entirely would be the regression; a reader must still be able to tell "the community removed
 * this" from "I hid this", which is also why the two switches stay side by side on a row.
 *
 * That all of this lives outside every template is load-bearing rather than incidental. With
 * sections installable, most shells will not provide a settings surface at all — and a community
 * that installs one which does not must still be able to change their template back.
 */

/** Read the space the *page* is for out of the address. `/spaces/space?id=<dataset id>`. */
const routeSpaceId = { $: 'navigation.params.id' };

const backLink: SchemaNode = {
  type: 'we-button',
  props: { variant: 'ghost', size: 'sm', ax: 'start', onClick: { $invoke: 'navigation.navigate', args: ['/spaces'] } },
  children: [
    { type: 'we-icon', props: { name: 'arrow-left' } },
    { type: 'we-text', props: { variant: 'label' }, children: ['All spaces'] },
  ],
};

/**
 * Which space this is, in one row — the picture, the name, and what kind of thing it is.
 *
 * Shared by both hosts. The page pairs it with a way back to the list and a way *into* the space;
 * the panel shows it alone, since you are already in the space and the panel's titlebar is the way
 * out. Neither of those belongs to the identity itself, so both are composed around it.
 */
export const spaceIdentity: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center' },
  children: [
    { type: 'we-avatar', props: { image: { $: 'space.avatar' }, initials: { $: 'space.name' }, size: 'md' } },
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'heading-sm' }, children: [{ $: 'space.name' }] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            {
              $: "space.kind != 'foreign' ? space.kind == 'shared' ? 'Shared space' : 'Personal space' : space.loading ? 'Loading…' : `Joined dataset — not yet a ${appearance.brand.name} space`",
            },
          ],
        },
      ],
    },
  ],
};

const pageHeader: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center', ax: 'between', wrap: true },
  children: [
    spaceIdentity,
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Open'] },
        { type: 'we-icon', props: { name: 'arrow-right' } },
      ],
    },
  ],
};

/**
 * A dataset with no Space record has nothing to configure yet — initializing it happens inside it,
 * where the gate can prefill from the foreign app's own model.
 */
const notAWeSpaceNotice: SchemaNode = {
  type: 'Column',
  props: { gap: '200', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    { type: 'we-text', props: { variant: 'label' }, children: ['Nothing to configure yet'] },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: [
        {
          $: '`This dataset was synced in from another app and has no ${appearance.brand.name} space in it. Open it to initialize one.`',
        },
      ],
    },
  ],
};

/**
 * Name and description save when the field is left, so the spinner is the only thing that says the
 * change was taken.
 *
 * It sits by the section heading rather than by the field, because a blur has usually moved the
 * cursor somewhere else by the time the write lands — a spinner where the cursor no longer is
 * reports to nobody.
 */
const saveMetaOnBlur = [
  {
    $if: {
      condition: { $: 'local.metaDirty' },
      then: [
        { $setLocal: 'saving', value: true },
        onSpace('updateSpaceMeta', 'name: local.editName, description: local.editDescription', {
          onFinally: [
            { $setLocal: 'metaDirty', value: false },
            { $setLocal: 'saving', value: false },
          ],
        }),
      ],
    },
  },
];

const isListed = { $: "space.discovery == 'listed'" };

/**
 * Whether the space appears on the global discovery globe.
 *
 * Reads `$space.discovery` rather than `spaceSettings.currentSpace.discovery` — the row being
 * configured is usually not the space on screen, and the store accessor would answer for the wrong
 * one. The write names the space for the same reason.
 *
 * The switch computes its next value from the current one rather than binding `event.detail`:
 * `discovery` is a two-valued string, not a boolean, and the current value is already on the row.
 */
const discoveryRow: SchemaNode = attributeRow({
  icon: 'globe',
  label: 'Discovery',
  value: expr`${isListed} ? 'Listed' : 'Hidden'`,
  description: expr`${isListed} ? \`Appears on the \${appearance.brand.name} discovery globe\` : 'Not shown in global discovery'`,
  control: {
    type: 'we-switch',
    props: {
      py: '400',
      checked: isListed,
      labelOn: 'Listed',
      labelOff: 'Hidden',
      onChange: onSpace('updateSpaceMeta', `discovery: ${isListed.$} ? 'hidden' : 'listed'`),
    },
  },
});

/** Write the place the editor holds, or take the place away when it holds none. */
const saveLocation = (extra: Record<string, unknown> = {}) => ({
  $if: {
    condition: { $: 'local.location' },
    then: onSpace('updateSpaceMeta', 'location: local.location', extra),
    else: onSpace('updateSpaceMeta', 'clearLocation: true', extra),
  },
});

const saveLocationOnBlur = [
  {
    $if: {
      condition: { $: 'local.locationDirty' },
      then: saveLocation({ onFinally: [{ $setLocal: 'locationDirty', value: false }] }),
    },
  },
];

/** Where the space says it is — the summary line, and the two buttons that change it. */
const locationRow: SchemaNode = attributeRow({
  icon: 'map-pin',
  label: 'Location',
  value: { $: "space.location ? `${space.location.city}, ${space.location.country}` : 'Not set'" },
  control: {
    type: 'Row',
    props: { ay: 'center', gap: '300' },
    children: [
      {
        type: 'we-button',
        props: { variant: 'soft', size: 'sm', onClick: { $toggleLocal: 'editLocation' } },
        children: [{ $: "local.editLocation ? 'Hide' : 'Edit'" }],
      },
      {
        type: '$if',
        props: {
          // Nothing to remove when there is no location, and a Remove button beside "Not set"
          // reads as an offer that does nothing.
          condition: { $: 'space.location' },
          then: {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'solid',
              tone: 'danger',
              onClick: [{ $setLocal: 'location', value: null }, onSpace('updateSpaceMeta', 'clearLocation: true')],
            },
            children: [
              { type: 'we-icon', props: { name: 'trash' } },
              { type: 'we-text', children: ['Remove'] },
            ],
          },
        },
      },
    ],
  },
});

/** The picker and the two name fields, opened by the row above. */
const locationEditor: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'local.editLocation' },
    then: {
      type: 'Column',
      props: { gap: '300' },
      children: [
        {
          type: 'we-form-field',
          props: { label: 'Location' },
          children: [
            {
              type: 'we-location-picker',
              props: {
                latitude: { $: 'local.location.latitude' },
                longitude: { $: 'local.location.longitude' },
                // Saved immediately rather than on blur: picking a place on a map is a deliberate,
                // finished act, and there is no field to leave.
                onChange: [{ $setLocal: 'location', value: { $: 'event.detail' } }, saveLocation()],
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.location' },
            then: {
              type: 'Row',
              props: { gap: '300' },
              children: [
                {
                  type: 'we-form-field',
                  props: { label: 'City', flex: '1' },
                  children: [
                    {
                      type: 'we-input',
                      props: {
                        value: { $: 'local.location.city' },
                        placeholder: 'City…',
                        onInput: [
                          { $setLocal: 'location', merge: { city: { $: 'event.detail' } } },
                          { $setLocal: 'locationDirty', value: true },
                        ],
                        onBlur: saveLocationOnBlur,
                      },
                    },
                  ],
                },
                {
                  type: 'we-form-field',
                  props: { label: 'Country', flex: '1' },
                  children: [
                    {
                      type: 'we-input',
                      props: {
                        value: { $: 'local.location.country' },
                        placeholder: 'Country…',
                        onInput: [
                          { $setLocal: 'location', merge: { country: { $: 'event.detail' } } },
                          { $setLocal: 'locationDirty', value: true },
                        ],
                        onBlur: saveLocationOnBlur,
                      },
                    },
                  ],
                },
              ],
            },
          },
        },
      ],
    },
  },
};

/**
 * What everyone in the space sees. Offered only where `space.canAdminister` says so — which is
 * an affordance, not a boundary: a shared space is a neighbourhood every member can write to.
 */
const communitySection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.canAdminister' },
    then: {
      type: 'Column',
      props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
      $localState: {
        editName: { type: 'string', initial: { $: 'space.name' } },
        editDescription: { type: 'string', initial: { $: 'space.description' } },
        metaDirty: { type: 'boolean', initial: false },
        saving: { type: 'boolean', initial: false },
        // One object rather than five scalar fields, all of which would need the same `$if` on the
        // space having a location at all. Read with dot notation, written with `merge`.
        location: { type: 'object', initial: { $: 'space.location' } },
        locationDirty: { type: 'boolean', initial: false },
        editLocation: { type: 'boolean', initial: false },
      },
      children: [
        {
          type: 'Row',
          props: { ax: 'between', ay: 'center', gap: '300' },
          children: [
            {
              type: 'Column',
              props: { gap: '100' },
              children: [
                { type: 'we-text', props: { variant: 'label' }, children: ['Community'] },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: ['Changes here are visible to everyone in this space.'],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: 'local.saving' },
                then: { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'Name' },
          children: [
            {
              type: 'we-input',
              props: {
                value: { $: 'local.editName' },
                disabled: { $: 'local.saving' },
                onInput: [
                  { $setLocal: 'editName', value: { $: 'event.detail' } },
                  { $setLocal: 'metaDirty', value: true },
                ],
                onBlur: saveMetaOnBlur,
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'Description' },
          children: [
            {
              type: 'we-textarea',
              props: {
                value: { $: 'local.editDescription' },
                disabled: { $: 'local.saving' },
                onInput: [
                  { $setLocal: 'editDescription', value: { $: 'event.detail' } },
                  { $setLocal: 'metaDirty', value: true },
                ],
                onBlur: saveMetaOnBlur,
              },
            },
          ],
        },
        discoveryRow,
        locationRow,
        locationEditor,
      ],
    },
  },
};

/**
 * Why a module is not showing, when a toggle alone would not say.
 *
 * Three layers decide this, and they fail differently: a module the community runs but you have not
 * installed needs a visit to global settings; one you installed but the community has off needs
 * someone who administers the space. Without naming which, the page shows an "on" switch beside a
 * module that is not there and offers no way to find out why.
 */
const moduleStatus: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'mod.enabled && !mod.installed' },
    then: {
      type: 'we-text',
      props: { variant: 'footnote', color: 'warning-text' },
      children: ['Run here, but not installed for you — turn it on in Settings → Modules.'],
    },
    else: {
      type: '$if',
      props: {
        condition: { $: 'mod.installed && !mod.enabled' },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: ['Not run in this space.'],
        },
      },
    },
  },
};

/**
 * The link that gets someone else in here.
 *
 * Only for a shared space — a personal one has no global id, so `shareLink` is empty and there is
 * nothing a link could reach. Shown rather than hidden behind the copy button, because a link is
 * something people also read out, screenshot, or paste somewhere the clipboard cannot follow.
 */
/**
 * How the space is reached from outside, off the space's row: `spaceStore.spaceInvites`, which only
 * WE's own chrome is granted, so an app drawing a list of spaces is never handed every space's link.
 */
const INVITE = 'spaceStore.spaceInvites[space.id]';

const shareSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${INVITE}.shareLink` },
    then: {
      type: 'Column',
      props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: { gap: '100' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Invite'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: ['Anyone with this link can open the space and choose to join it.'],
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: '200', ay: 'center', wrap: true },
          children: [
            {
              type: 'we-text',
              props: {
                variant: 'footnote',
                // The designated shrinker. `minWidth: '0'` is the load-bearing half: `truncate` sets
                // `white-space: nowrap`, so this item's min-content width is the whole link, and a flex
                // item's automatic minimum is exactly that — it refused every request to compress and
                // pushed the panel sideways instead of eliding.
                flex: '1 1 auto',
                minWidth: '0',
                truncate: true,
                p: '200',
                bg: 'surface',
                r: '200',
              },
              children: [{ $: `${INVITE}.shareLink` }],
            },
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                onClick: { $invoke: 'spaceStore.copyShareLink', args: [{ $: 'space.id' }] },
              },
              children: [
                { type: 'we-icon', props: { name: 'copy' } },
                { type: 'we-text', props: { variant: 'label' }, children: ['Copy'] },
              ],
            },
          ],
        },
        // Guest invite link — zero-friction entry for someone without an account.
        // Hidden when no server URL exists (local executor).
        {
          type: '$if',
          props: {
            condition: { $: `${INVITE}.guestLink` },
            then: {
              type: 'Column',
              props: { gap: '100', mt: '200' },
              children: [
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: ['Or share a guest link — no account or download needed.'],
                },
                {
                  type: 'Row',
                  props: { gap: '200', ay: 'center', wrap: true },
                  children: [
                    {
                      type: 'we-text',
                      props: {
                        variant: 'footnote',
                        // The designated shrinker. `minWidth: '0'` is the load-bearing half: `truncate` sets
                        // `white-space: nowrap`, so this item's min-content width is the whole link, and a flex
                        // item's automatic minimum is exactly that — it refused every request to compress and
                        // pushed the panel sideways instead of eliding.
                        flex: '1 1 auto',
                        minWidth: '0',
                        truncate: true,
                        p: '200',
                        bg: 'surface',
                        r: '200',
                      },
                      children: [{ $: `${INVITE}.guestLink` }],
                    },
                    {
                      type: 'we-button',
                      props: {
                        variant: 'soft',
                        size: 'sm',
                        onClick: { $invoke: 'spaceStore.copyGuestLink', args: [{ $: 'space.id' }] },
                      },
                      children: [
                        { type: 'we-icon', props: { name: 'copy' } },
                        { type: 'we-text', props: { variant: 'label' }, children: ['Copy guest link'] },
                      ],
                    },
                  ],
                },
              ],
            },
          },
        },
      ],
    },
    // Not shared yet: a new shared space is usable before its share finishes, and may fail to share.
    else: {
      type: '$if',
      props: {
        condition: { $: `${INVITE}.sharing` },
        then: {
          type: 'Column',
          props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Invite'] },
            {
              type: 'we-text',
              props: {
                variant: 'footnote',
                color: { $: `${INVITE}.sharing == 'failed' ? 'danger-text' : 'text-faint'` },
              },
              children: [
                {
                  $: `${INVITE}.sharing == 'failed' ? 'Could not share this space: ' + ${INVITE}.shareError : 'Sharing this space. Its link appears here when it is ready.'`,
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: `${INVITE}.sharing == 'failed'` },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'secondary',
                    size: 'sm',
                    onClick: { $invoke: 'spaceStore.shareSpace', args: [{ $: 'space.id' }] },
                  },
                  children: ['Try again'],
                },
              },
            },
          ],
        },
      },
    },
  },
};

/**
 * This agent's own template and theme for this space, overriding what the community set.
 *
 * Offered to everyone, not just whoever administers the space — this changes nothing another member
 * sees. That asymmetry is the point of the section: the community's defaults are a starting position,
 * not a constraint on how you personally read the place.
 *
 * `''` is a real option rather than an empty state, labelled "Use the space's default" — someone who
 * has overridden needs a way back, and a picker with no such entry silently makes the override
 * permanent.
 */
const personalAppearanceSection: SchemaNode = {
  type: 'Column',
  props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Appearance, for you'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: ['How this space looks when you open it. Only you see these.'],
        },
      ],
    },
    {
      type: 'we-form-field',
      props: { label: 'Template' },
      children: [
        {
          type: 'we-select',
          props: {
            value: { $: 'spaceStore.spaceFeatures[space.id].templateOverride' },
            options: { $: 'appearance.templateOverrideOptions' },
            onChange: {
              $invoke: 'appearance.setSpaceTemplateOverride',
              args: [{ $: 'event.detail' }, { $: 'space.id' }],
            },
          },
        },
      ],
    },
    {
      type: 'we-form-field',
      props: { label: 'Theme' },
      children: [
        {
          type: 'we-select',
          props: {
            value: { $: 'spaceStore.spaceFeatures[space.id].themeOverride' },
            options: { $: 'appearance.themeOverrideOptions' },
            onChange: {
              $invoke: 'appearance.setSpaceThemeOverride',
              args: [{ $: 'event.detail' }, { $: 'space.id' }],
            },
          },
        },
      ],
    },
  ],
};

const moduleRow: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', ax: 'between', gap: '300', py: '200' },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: { $: 'mod.icon' }, size: '20px' } },
        {
          type: 'Column',
          props: { gap: '100' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'mod.name' }] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [{ $: 'mod.description' }],
            },
            moduleStatus,
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: '400', ay: 'center' },
      children: [
        // Personal: mute it here without touching what anyone else sees. Phrased as "show for me"
        // rather than "mute" so both switches read the same way round — on means visible.
        {
          type: 'Column',
          props: { gap: '100', ax: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: ['For me'] },
            {
              type: 'we-switch',
              props: {
                size: 'sm',
                checked: { $: 'mod.visible' },
                // Nothing to show while the module is not installed, so the control cannot do what
                // it appears to. The note beside it says where to change that.
                disabled: { $: '!mod.installed' },
                // A bare `$event.detail`, never wrapped: an operator object around it would be
                // evaluated at render time, before the event exists. See `setModuleVisible`.
                onChange: {
                  $invoke: 'spaceSettings.setModuleVisible',
                  args: [{ $: 'mod.id' }, { $: 'event.detail' }, { $: 'space.id' }],
                },
              },
            },
          ],
        },
        // Community: only offered to whoever may administer the space.
        {
          type: 'Column',
          props: { gap: '100', ax: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: ['For everyone'] },
            {
              type: 'we-switch',
              props: {
                size: 'sm',
                checked: { $: 'mod.enabled' },
                disabled: { $: '!space.canAdminister' },
                onChange: onSpace('setModuleEnabled', 'module: mod.id, on: event.detail'),
              },
            },
          ],
        },
      ],
    },
  ],
};

const modulesSection: SchemaNode = {
  type: 'Column',
  props: { gap: '200', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Modules'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            {
              $: "space.canAdminister ? 'What this space runs, and what you want to see of it. Only the right-hand switch affects other members.' : 'What this space runs, and what you want to see of it. Changing what everyone sees needs someone who administers the space.'",
            },
          ],
        },
      ],
    },
    {
      type: '$each',
      props: { items: { $: 'spaceStore.spaceFeatures[space.id].modules' }, as: 'mod' },
      children: [moduleRow],
    },
  ],
};

/**
 * One capability setting's control, for one level.
 *
 * Written once and used for both columns, because the two differ only in what they read and what
 * they write — and because the personal column used to render a `we-switch` whatever the setting's
 * type was, which would have bound a select's string to a checkbox the moment anything but a boolean
 * was declared.
 */
function settingControl(options: {
  value: SchemaProp;
  disabled: SchemaProp;
  /** The handler writing the value the control reports, given the expression for it. */
  write: (detail: string) => SchemaProp;
}): SchemaNode {
  const { value, disabled } = options;
  // `event.detail` read where the handler's argument is evaluated — when the event fires, never at
  // render time, before the event exists. The same rule as the module switches above.
  const write = options.write('event.detail');
  return {
    type: '$if',
    props: {
      condition: { $: "setting.type == 'boolean'" },
      then: { type: 'we-switch', props: { size: 'sm', checked: value, disabled, onChange: write } },
      else: {
        type: '$if',
        props: {
          condition: { $: "setting.type == 'enum'" },
          then: {
            type: 'we-select',
            props: { size: 'sm', options: { $: 'setting.options' }, value, disabled, onChange: write },
          },
          else: { type: 'we-input', props: { size: 'sm', value, disabled, onInput: write } },
        },
      },
    },
  };
}

/** A control under the word saying who it answers for — the shape the module rows above use. */
function settingColumn(label: string, control: SchemaNode): SchemaNode {
  return {
    type: 'Column',
    props: { gap: '100', ax: 'center' },
    children: [{ type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: [label] }, control],
  };
}

/** This agent's own answer to the setting the row is about, or nothing where they have no say. */
const MINE = 'find(spaceSettings.myModuleSettings, { group: setting.group, key: setting.key })';

/**
 * What each capability lets this space decide — rendered from what the modules declare.
 *
 * Nothing here names a setting. The rows come from `spaceStore.spaceModuleSettings`, which is built
 * from every installed module's `settings` declaration, so a module that adds one gets a control
 * with nothing to register anywhere — the step whose omission is otherwise silent, and the same
 * trick `entities.displays` plays for a record's own form.
 *
 * Two answers per row where both apply, under `For me` and `For everyone`, exactly as the module
 * list above does — the labels are what make a pair of switches legible as a pair rather than as two
 * unexplained controls.
 *
 * Two things a row has to say that a plain switch cannot. **Whether this level has an opinion at
 * all**, since silence is not `false` and a reset has to be able to restore it — hence `Use default`
 * beside a row that has been set. And **whether a level it answers to has already refused**: a
 * community that has switched recording off cannot be overruled from the personal column, and a
 * control that took the press and sprang back would read as broken rather than as a rule.
 */
const moduleSettingsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(spaceStore.spaceModuleSettings)' },
    then: {
      type: 'Column',
      props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'spaceStore.spaceModuleSettings' }, as: 'setting' },
          children: [
            {
              type: 'Row',
              props: { width: '100%', gap: '400', ay: 'center' },
              children: [
                {
                  type: 'Column',
                  props: { gap: '100', flex: '1', minWidth: '0' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: '200', ay: 'center', wrap: true },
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
                          /*
                            The reason, or — where a level this space answers to has taken the
                            decision away — what took it. Saying nothing there leaves a disabled
                            control with no account of itself, which is the failure the whole row
                            shape exists to avoid.
                          */
                          $: `setting.locked ? 'Set by this deployment, so it cannot be changed here.' : (${MINE}.locked ? 'Switched off for everyone in this space, so you cannot turn it on for yourself.' : (setting.description ?? ''))`,
                        },
                      ],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    // Something to undo only where this level itself has spoken — a value inherited
                    // from the deployment is not this screen's to reset.
                    condition: { $: 'setting.set && space.canAdminister' },
                    then: {
                      type: 'we-tooltip',
                      props: { content: 'Stop deciding this here' },
                      children: [
                        {
                          type: 'we-button',
                          props: {
                            variant: 'ghost',
                            size: 'xs',
                            onClick: onSpace('setSpaceModuleSetting', 'group: setting.group, key: setting.key'),
                          },
                          children: ['Use default'],
                        },
                      ],
                    },
                  },
                },
                {
                  type: 'Row',
                  props: { gap: '400', ay: 'center', flexShrink: '0' },
                  children: [
                    {
                      /*
                        Mine, and only where this setting is mine to answer. The two lists are
                        filtered by level, so a setting the community owns alone has nothing here
                        rather than a control that does nothing.
                      */
                      type: '$if',
                      props: {
                        condition: { $: MINE },
                        then: settingColumn(
                          'For me',
                          settingControl({
                            value: { $: `${MINE}.value` },
                            disabled: { $: `${MINE}.locked` },
                            write: (detail) => ({
                              $invoke: 'spaceSettings.setMyModuleSetting',
                              args: [{ $: 'setting.group' }, { $: 'setting.key' }, { $: detail }],
                            }),
                          }),
                        ),
                      },
                    },
                    settingColumn(
                      'For everyone',
                      settingControl({
                        value: { $: 'setting.value' },
                        disabled: { $: '!space.canAdminister || setting.locked' },
                        write: (detail) =>
                          onSpace('setSpaceModuleSetting', `group: setting.group, key: setting.key, value: ${detail}`),
                      }),
                    ),
                  ],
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
 * The space's call policy — what everyone's calls here run on, stored in the neighbourhood so
 * every member's executor reads the same configuration. Only shown when the call module runs here
 * AND the executor supports SFU configuration.
 *
 * A switch for mesh or the SFU, and the choice of SFU service. The executor also takes `gateway`
 * and `cascaded` (SFUs across executors) and a mesh limit; neither is offered, because a call never
 * migrates on its own — it runs on what it started with until somebody in it switches it (the
 * call's own settings popover). The mesh limit keeps its stored value, which only sizes an SFU room
 * at four times it.
 *
 * Only the space's creator can change it: the executor refuses anyone else's write, and the
 * call store shows that refusal.
 *
 * The call module reads and writes the policy of the open space only, so another space's settings
 * say to open it instead: controls there would show the open space's choices and change them.
 */
export const callSettingsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.id == datasetStore.currentDataset.id' },
    then: {
      type: '$if',
      props: {
        condition: { $: 'modules.call.callConfigSupported && space.canAdminister' },
        then: {
          type: 'Column',
          props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
          children: [
            {
              type: 'Row',
              props: { ax: 'between', ay: 'center', gap: '300' },
              children: [
                {
                  type: 'Column',
                  props: { gap: '100' },
                  children: [
                    { type: 'we-text', props: { variant: 'label' }, children: ['Start calls on a relay'] },
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-faint' },
                      children: ['Better for large calls. When off, everyone in a call connects directly.'],
                    },
                  ],
                },
                {
                  type: 'we-switch',
                  props: {
                    size: 'sm',
                    checked: { $: 'modules.call.newCallsUseSfu' },
                    disabled: { $: 'modules.call.callConfigSaving' },
                    onChange: { $invoke: 'modules.call.setNewCallsUseSfu', args: [{ $: 'event.detail' }] },
                  },
                },
              ],
            },
            {
              type: 'we-form-field',
              props: { label: 'Relay', description: "Carries this space's calls when they use a relay." },
              children: [
                {
                  type: 'we-select',
                  props: {
                    size: 'sm',
                    width: '100%',
                    options: { $: 'modules.call.callRelayOptions' },
                    value: { $: 'modules.call.callRelay' },
                    disabled: { $: 'modules.call.callConfigSaving' },
                    onChange: { $invoke: 'modules.call.chooseCallRelay', args: [{ $: 'event.detail' }] },
                  },
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: "modules.call.callRelay == 'other'" },
                then: {
                  type: 'we-form-field',
                  props: { label: 'Relay address', error: { $: 'modules.call.callRelayError' } },
                  children: [
                    {
                      type: 'we-input',
                      props: {
                        size: 'sm',
                        placeholder: 'wss://example.org',
                        value: { $: 'modules.call.callRelayUrl' },
                        disabled: { $: 'modules.call.callConfigSaving' },
                        onChange: { $invoke: 'modules.call.setCallRelayUrl', args: [{ $: 'event.detail' }] },
                      },
                    },
                  ],
                },
              },
            },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                'Changes apply to calls that start afterwards. Anyone in a call can also switch it from the call settings.',
              ],
            },
          ],
        },
      },
    },
    // A personal space has no call policy, and a build without calls has nothing to say.
    else: {
      type: '$if',
      props: {
        condition: { $: "modules.call && space.kind == 'shared' && space.canAdminister" },
        then: {
          type: 'Column',
          props: { gap: '100', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Calls'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: ['Open this space to change its call settings.'],
            },
          ],
        },
      },
    },
  },
};

/**
 * Whether new conversations here start out extracted automatically — a community default, and
 * priced like one.
 *
 * A default and only that: each call or channel holds its own answer, copied from this when it is
 * made, and is changed from the Interpretation panel by whoever is in it. Said in the copy, because the
 * obvious reading of a switch in settings is that it governs everything now, and a community that
 * flipped it expecting a meeting under way to stop would see nothing happen.
 *
 * Its own section rather than a row in Modules, because it is not a module: it is what one of them
 * is allowed to do while nobody is watching. Worded to say who pays, since the cost is the part
 * that is easy to miss — a standing watch spends an LLM call on whichever member's node wins the
 * election, and writes what it finds into everyone's copy of the space.
 */
const autoInterpretSection: SchemaNode = {
  type: 'Column',
  props: { gap: '200', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Row',
      props: { width: '100%', gap: '400', ay: 'center' },
      children: [
        {
          type: 'Column',
          props: { gap: '100', flex: '1' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Interpret new calls automatically'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                {
                  /*
                    "Tasks and events" was right while those were the only two classes extraction
                    could produce. What it looks for is now whichever of this space's models are
                    marked for it — including any the community defined — so the sentence names the
                    act rather than enumerating a list that is no longer fixed.
                  */
                  $: "space.canAdminister ? 'Where a new call or channel starts. Whatever it is set to look for is written down as the conversation happens, without anyone pressing Interpret. Each conversation can then be changed in the Interpretation panel. Runs on a member’s node and costs them an AI call each time.' : 'Where a new call or channel starts. Each conversation can be changed in the Interpretation panel by whoever is in it. Changing this default needs someone who administers the space.'",
                },
              ],
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            size: 'sm',
            checked: { $: 'spaceSettings.currentSpace.autoInterpret == true' },
            disabled: { $: '!space.canAdminister' },
            onChange: onSpace('setSpaceInterpretation', 'autoInterpret: event.detail'),
          },
        },
      ],
    },
  ],
};

/**
 * Whether extraction shows its working to the whole space.
 *
 * Beside auto-interpretation because it is the same feature seen from the other side: whoever turned
 * that on is exactly who might want to see what it is doing. It was a switch inside each expanded
 * pass in the call bar, which repeated one setting per row and implied it applied to that pass.
 *
 * Framed as bandwidth rather than privacy, because that is what it is. In a call the prompt is
 * built from a transcript every participant already holds, so nothing here is hidden from them —
 * it is simply tens of KB per pass on a transport meant for small messages, which is a poor
 * standing default and a very reasonable thing to switch on while working on extraction.
 */
/**
 * How deep conversations go here.
 *
 * Beside automatic interpretation because it is the same kind of decision: a community answering for
 * everyone about what one of WE's own capabilities does, rather than a module being switched on.
 *
 * The wording is careful about what changes, because the honest answer is "less than you would
 * think": replies are stored as a tree either way, so flat withholds the button that grows one and
 * nothing else. A thread already three deep stays three deep and stays readable, and turning
 * fractal back on lets it grow again. Said plainly, because a setting that sounded like it
 * restructured a year of conversation is one nobody would touch.
 */
const threadModeSection: SchemaNode = {
  type: 'Column',
  props: { gap: '200', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Row',
      props: { width: '100%', gap: '400', ay: 'center' },
      children: [
        {
          type: 'Column',
          props: { gap: '100', flex: '1' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Replies to replies'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                {
                  $: "space.canAdminister ? 'Whether a reply can itself be replied to, the way a forum thread branches — or whether answers all hang off the thing itself. Nothing is rewritten either way: threads that already branch stay as they are, and turning this back on lets them grow again.' : 'Whether a reply can itself be replied to. Changing this needs someone who administers the space.'",
                },
              ],
            },
          ],
        },
        {
          type: 'we-select',
          props: {
            size: 'sm',
            width: '180px',
            // Anything but the stored 'flat' reads as fractal, so a space that predates the setting
            // shows what it has always done rather than an empty picker.
            value: { $: "spaceSettings.currentSpace.threadMode == 'flat' ? 'flat' : 'fractal'" },
            disabled: { $: '!space.canAdminister' },
            options: [
              { label: 'Branching', value: 'fractal' },
              { label: 'One level', value: 'flat' },
            ],
            onChange: onSpace('setThreadMode', 'mode: event.detail'),
          },
        },
      ],
    },
  ],
};

/**
 * Which models a new conversation here starts out extracting.
 *
 * The middle of three layers. The codebase decides what is a *candidate* — an entity earns that by
 * having AI hints, a dedup key and no required field a model cannot satisfy, which is why no image
 * or file block is one. This decides which candidates a new call or channel here starts with, as a
 * copy. Each conversation then holds its own list, changed from the Interpretation panel.
 *
 * That middle layer exists because the alternative is WE asserting what every community's calls are
 * about. Tasks and events as a fixed default is an assumption about meeting culture; a space that
 * runs birdwatching walks wants its own model on and tasks off, and only it can know that.
 *
 * A space that has never touched this keeps what was hardcoded before the setting existed, so
 * nothing changes underneath anyone — the first toggle writes the whole resolved list and the
 * community owns it from then on.
 *
 * Administer-only, like the switches above: what a space extracts is written into everyone's copy
 * and spends whichever member's node runs the pass.
 */
const interpretationTargetsSection: SchemaNode = {
  type: 'Column',
  props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['What new calls look for'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            {
              $: "space.canAdminister ? 'The models a new call or channel starts out looking for. Each conversation can then add or remove them in the Interpretation panel. Every model named costs tokens on every pass, so keep the list to what this community actually talks about.' : 'The models a new call or channel starts out looking for. Changing this default needs someone who administers the space.'",
            },
          ],
        },
      ],
    },
    /*
      Every candidate, ticked or not — rather than only what is on.

      A list of what is enabled cannot be turned into a list of what could be, so a settings page
      that showed only the current targets would give a community no way to add one. The rows come
      from `entities.interpretable`, which is core vocabulary marked interpretable plus this
      space's own adopted models.
    */
    {
      type: '$if',
      props: {
        condition: { $: 'count(entities.interpretable)' },
        then: {
          type: 'Column',
          props: { gap: '100' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'entities.interpretable' }, as: 'candidate' },
              children: [
                {
                  type: 'Row',
                  props: { width: '100%', gap: '300', ay: 'center' },
                  children: [
                    { type: 'we-text', props: { flex: '1' }, children: [{ $: 'candidate' }] },
                    {
                      type: 'we-switch',
                      props: {
                        size: 'sm',
                        label: { $: 'candidate' },
                        checked: { $: 'candidate in spaceStore.interpretationTargets' },
                        disabled: { $: '!space.canAdminister' },
                        onChange: onSpace('setSpaceInterpretation', 'entity: candidate, on: event.detail'),
                      },
                    },
                  ],
                },
              ],
            },
            /*
              What a connection can reach, said where the choice is made.

              A pass is shown the existing records of the models it is looking for and no others, so a
              connection can only join things of those models. Relationship on its own therefore finds
              nothing to connect, every pass, with nothing anywhere saying why.
            */
            {
              type: '$if',
              props: {
                condition: { $: "'Relationship' in spaceStore.interpretationTargets" },
                then: {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: [
                    'Relationship connects things of the other models switched on here, new or already found. On its own it has nothing to connect.',
                  ],
                },
              },
            },
          ],
        },
        /*
          Not an error, and the one place it can be acted on.

          A space has candidates unless somebody has been through the vocabulary; a community that
          defines its own model marks it here by ticking the wizard's switch, which enrols it in
          this list on save.
        */
        else: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: ['Nothing in this space can be interpreted yet. Models declare it, in Vocabulary.'],
        },
      },
    },
  ],
};

/**
 * A rule and a label saying who the controls beneath it affect.
 *
 * Light chrome on purpose — the page is already a stack of bordered cards, and a heavier grouping
 * device on top of that reads as two nesting systems arguing. A label, a muted line and a rule is
 * enough to say "everything under here has the same audience".
 *
 * `readOnlyWhen` names a condition under which the group is visible but not editable, so the heading
 * can say so once instead of every card repeating it.
 */
const groupHeading = (label: string, description: string, editableWhen?: SchemaProp): SchemaNode => ({
  type: 'Column',
  props: { gap: '100', pt: '200', borderTop: '1px solid border' },
  children: [
    { type: 'we-text', props: { variant: 'label', color: 'text' }, children: [label] },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: [
        editableWhen
          ? expr`${editableWhen} ? ${description} : ${`${description} Changing them needs someone who administers the space.`}`
          : description,
      ],
    },
  ],
});

/**
 * Who is affected by a whole tab, said once at the top of it.
 *
 * The lighter sibling of {@link groupHeading}, for a tab whose contents all have the same audience —
 * there is nothing to separate from, so a rule and a bold label would be drawing a boundary around
 * the only thing present.
 */
const audienceNote = (text: string, editableWhen?: SchemaProp): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-faint' },
  children: [
    editableWhen
      ? expr`${editableWhen} ? ${text} : ${`${text} Changing them needs someone who administers the space.`}`
      : text,
  ],
});

/**
 * The tabs, in the order somebody works through a new space: what it is, who looks after it, how it
 * looks, what it has, what its words mean, and the rules its work follows.
 *
 * Vocabulary and Workflows come late because they are the deepest and the least often visited — and
 * because Vocabulary is enormous, which is most of why these are tabs at all. Status is last: it is
 * for finding out why a space does not sync, not for setting it up.
 *
 * Choosing a tab also says whether Status is open, which is what reads the status and stops reading
 * it (`spaceStore.watchSpaceStatus`). It is not one of the sections a control elsewhere can open
 * the panel at, so it is only ever opened by its own click. The tab outlives a walk to another
 * space in the docked panel, and the store's watch goes along with it.
 */
const TABS = [
  // `icon:` entries, so the icon bundler sees them — the phone's list draws them (see `phoneList`).
  { key: 'about', label: 'About', icon: 'info' },
  { key: 'people', label: 'People', icon: 'users' },
  { key: 'appearance', label: 'Appearance', icon: 'palette' },
  { key: 'features', label: 'Features', icon: 'puzzle-piece' },
  { key: 'vocabulary', label: 'Vocabulary', icon: 'book-open-text' },
  { key: 'workflows', label: 'Workflows', icon: 'flow-arrow' },
  { key: 'status', label: 'Status', icon: 'pulse' },
];

/** Reads the status of the space on screen while Status is the section being opened, and stops otherwise. */
const watchStatus = (key: string): SchemaProp => ({
  $invoke: 'spaceStore.watchSpaceStatus',
  args: [key === 'status' ? { $: 'space.id' } : ''],
});

/**
 * The panel on a phone: the list of its sections, then the section chosen, with a way back.
 *
 * On a phone the panel covers the window, and the tabs across the top scrolled sideways: Features
 * was cut at the edge and the rest off the screen. So the two take turns, as app Settings does on a
 * phone: the list until a section is chosen, then that section under Back and its name.
 *
 * Measured against the window (`layoutStore.narrowWindow`), not the panel's own box: on a desktop the
 * panel is as narrow as a phone, and there the tabs fit and stay. Only the panel (`fill`) does this;
 * the page in Settings → Spaces & data keeps its tabs.
 */
const PANEL_PHONE = 'layoutStore.narrowWindow';
/** On a phone, with a section open — the list is put away. */
const PANEL_PHONE_PAGE = `${PANEL_PHONE} && local.tabPage`;
/** On a phone, with the list showing — every section is put away. */
const PANEL_PHONE_LIST = `${PANEL_PHONE} && !local.tabPage`;

/**
 * The phone's list of sections, one full-width row each.
 *
 * Put away rather than unmounted while a section is open, so Back returns focus to the very entry
 * that opened it: the entry takes focus as its `autofocus` turns on (`we-button`).
 */
const phoneList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: PANEL_PHONE },
    then: {
      type: 'Column',
      props: { gap: '100', width: '100%', display: { $: `${PANEL_PHONE_LIST} ? 'flex' : 'none'` } },
      children: TABS.map((tab) => ({
        type: 'we-button',
        props: {
          variant: 'ghost',
          width: '100%',
          ax: 'start',
          autofocus: { $: `${PANEL_PHONE_LIST} && local.tabFrom == '${tab.key}'` },
          onClick: [
            { $setLocal: 'tabFrom', value: tab.key },
            { $setLocal: 'tab', value: tab.key },
            { $setLocal: 'tabPage', value: true },
            watchStatus(tab.key),
          ],
        },
        children: [
          { type: 'we-icon', props: { name: tab.icon } },
          { type: 'we-text', children: [tab.label] },
        ],
      })),
    },
  },
};

/**
 * A section's header on a phone: Back to the list, and the section's name under it, which the tabs
 * said before. Back takes focus as the section arrives, because the entry pressed has just gone.
 */
const phonePageHeader: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: PANEL_PHONE_PAGE },
    then: {
      type: 'Column',
      // `ax: 'start'`: a stretched Back centres its words; app Settings' Back sits at the start.
      props: { gap: '200', width: '100%', flex: '0 0 auto', ax: 'start' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            autofocus: true,
            // Opened on a section directly, nothing in the list opened it: focus goes to that section's entry.
            onClick: [
              { $setLocal: 'tabFrom', value: { $: 'local.tab' } },
              { $setLocal: 'tabPage', value: false },
              // The list draws no section, so Status stops being read.
              watchStatus(''),
            ],
          },
          children: [
            { type: 'we-icon', props: { name: 'caret-left' } },
            { type: 'we-text', children: ['Back'] },
          ],
        },
        ...TABS.map((tab): SchemaNode => ({
          type: '$if',
          props: {
            condition: expr`local.tab == ${tab.key}`,
            then: { type: 'we-text', props: { variant: 'heading-sm' }, children: [tab.label] },
          },
        })),
      ],
    },
  },
};

/** `node`, except in the panel on a phone (`fill`), where the list and its sections stand in for it. */
const phoneless = (fill: boolean | undefined, node: SchemaNode): SchemaNode =>
  fill ? { type: '$if', props: { condition: { $: `!${PANEL_PHONE}` }, then: node } } : node;

/**
 * The space's workflows and their editor, as the Workflows page draws them: here so a template with
 * no page of its own for them still leaves a way to write one. The workflow shown is this tab's own
 * state rather than the address — the panel has no address of its own, and a link to a workflow
 * opens a template's page, not this.
 */
const workflowsSection: SchemaNode = {
  type: 'Column',
  // On a card, as every other tab's contents are: the page's sunken chips would vanish on chrome.
  props: { width: '100%', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  /*
    Showing the workflow it was opened about, where it was: an inspector's "Open" in a template with
    no Workflows page of its own asks for this tab with the workflow's name (`shell.openSpaceSettings`).
  */
  $localState: {
    ...FLOWS_LOCALS,
    flow: {
      type: 'string',
      initial: { $: "shellStore.spaceSettingsTab == 'workflows' ? shellStore.spaceSettingsFocus : ''" },
    },
  },
  children: [workflowsPage({})],
};

/**
 * One tab's contents, mounted only while it is the open one.
 *
 * `$if` rather than `$animate`, so the tab you are not looking at costs nothing — Vocabulary alone
 * holds three live subscriptions and the model wizard. What that unmounts is safe here: the name and
 * description fields save on blur, and clicking a tab *is* the blur, so a switch cannot lose an edit
 * the way it would in a form that saved on submit.
 *
 * `fill` is the panel's shape: the tab strip is pinned and *this* is what scrolls, so the tabs stay
 * reachable in a box a few hundred pixels tall. The page wants the opposite — it scrolls as a whole,
 * inside the overlay — and a scroll region there would be a second scrollbar inside the first. In the
 * panel on a phone, no section is drawn while the list is (see `PANEL_PHONE`).
 */
const tabPanel = (key: string, children: SchemaNode[], fill?: boolean): SchemaNode => {
  const body: SchemaNode = { type: 'Column', props: { gap: '400', width: '100%' }, children };
  return {
    type: '$if',
    props: {
      condition: fill ? { $: `local.tab == '${key}' && !(${PANEL_PHONE_LIST})` } : expr`local.tab == ${key}`,
      then: fill ? { type: 'we-scroll-area', props: { flex: '1', width: '100%' }, children: [body] } : body,
    },
  };
};

/**
 * The settings themselves, for whichever space `id` names (its dataset id).
 *
 * `$each` over a one-item filter rather than a `$find`, because it is the context variable that is
 * wanted: every control below reads `space.id` to name what it is writing to. `chrome` is
 * whatever the host puts above the tabs, and it is inside the loop because it names the space too.
 *
 * The tab lives in `$localState` rather than a route: the panel has no router, and giving the page
 * one would make the two hosts differ in a way a reader would have to learn. It is plain state, not
 * `persist`ed — which tab you last had open is a fact about the last space you configured, and
 * restoring Vocabulary onto a space that has none is a worse first frame than starting at About.
 *
 * `fill` says the host has given this a box to fit rather than a page to grow down: the column takes
 * the height it is offered and the open tab scrolls inside it. See {@link tabPanel}.
 */
export function spaceSettingsBody(id: SchemaProp, chrome: SchemaNode[], fill?: boolean): SchemaNode {
  // A flex child that fills its parent needs a zero minimum as well as a grow — its automatic
  // minimum is its content, so without this the column grows past the panel instead of scrolling.
  const fills = fill ? { flex: '1', minHeight: '0' } : {};
  return {
    /*
      The wrapper exists for one reason: the open tab must outlive the row.

      `$each` renders through a reference-keyed `<For>`, and the list of spaces once built a
      fresh object per row whenever the space changed — so a write to the space rebuilt this whole
      subtree. With the tab declared inside the loop, flicking a view or an extraction target
      destroyed the `$localState` holding it and re-created it at `'about'`. The rows now change in
      place and keep their identity, but the tab still belongs out here: which tab is open is a fact
      about the panel, not about the row the filter happens to return.
    */
    type: 'Column',
    props: { width: '100%', ...fills },
    /*
      Where this opens, from whoever opened it — see `shellStore.spaceSettingsTab`.

      An `initial` rather than a bound value, and the difference is the whole point: a control
      elsewhere can point at the tab holding the setting it is about, and the reader is then free to
      walk away from it. Bound, they would be dragged back the moment anything re-evaluated.
    */
    $localState: {
      tab: { type: 'string', initial: { $: 'shellStore.spaceSettingsTab' } },
      /*
        In the panel on a phone, whether a section is open rather than the list — see `PANEL_PHONE`.
        Open from the start where the panel was opened on a section other than the first: a control
        elsewhere pointing at the setting it is about lands on that section, not on the list.
        `tabFrom` is the entry that opened it, for Back to give focus to.
      */
      ...(fill
        ? {
            tabPage: { type: 'boolean', initial: { $: "shellStore.spaceSettingsTab != 'about'" } },
            tabFrom: { type: 'string', initial: '' },
          }
        : {}),
    },
    children: [
      {
        type: '$each',
        props: {
          items: expr`filter(shell.spaces, { id: ${id}, kind: ['personal', 'shared', 'foreign'] })`,
          as: 'space',
        },
        children: [
          {
            type: 'Column',
            props: { gap: '400', width: '100%', ...fills },
            children: [
              // On a phone's section the header names it instead, and Back is first.
              ...(fill
                ? chrome.map((node): SchemaNode => ({
                    type: '$if',
                    props: { condition: { $: `!(${PANEL_PHONE_PAGE})` }, then: node },
                  }))
                : chrome),
              /*
                A space not on screen says who runs it once its rules have been read, which opening
                this page asks for. Until then its controls wait rather than show as refused.
              */
              {
                type: '$if',
                props: {
                  condition: { $: "space.canAdminister == null && space.kind != 'foreign'" },
                  then: {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-faint' },
                    children: ['Checking who runs this space…'],
                  },
                },
              },
              {
                type: '$if',
                props: {
                  condition: { $: "space.kind != 'foreign'" },
                  then: {
                    type: 'Column',
                    props: { gap: '400', width: '100%', ...fills },
                    children: [
                      ...(fill ? [phoneList, phonePageHeader] : []),
                      // In the panel on a phone, the list above stands in for the strip.
                      phoneless(fill, {
                        type: 'we-tabs',
                        props: {
                          selectedKey: { $: 'local.tab' },
                          gap: '100',
                          width: '100%',
                          // Never squeezed by the scroll region beside it: the strip is how you reach
                          // the other tabs, so it is the last thing that should give up height.
                          flex: '0 0 auto',
                          // Dragged narrow, four tabs do not fit — and a panel clips rather than
                          // scrolling, so without these the last tab is simply unreachable.
                          // `minWidth` releases the flex item's automatic minimum size, which is
                          // otherwise the tabs' own content width — so the strip would refuse to
                          // narrow and overflow the panel instead of scrolling inside it.
                          minWidth: '0',
                          overflowX: 'auto',
                        },
                        children: TABS.map((tab) => ({
                          type: 'we-tab',
                          props: {
                            key: tab.key,
                            label: tab.label,
                            onClick: [{ $setLocal: 'tab', value: tab.key }, watchStatus(tab.key)],
                          },
                        })),
                      }),

                      /*
                    About — the space's own identity, and the link that gets someone else into it.

                    Community-owned throughout, which is why the note says so once rather than each
                    card repeating it. `communitySection` is itself gated on being able to
                    administer, so a member who cannot sees the invite link alone: correct, if
                    sparse, and the note explains the sparseness.
                  */
                      tabPanel(
                        'about',
                        [
                          audienceNote('Everyone in this space sees these.', { $: 'space.canAdminister' }),
                          communitySection,
                          shareSection,
                        ],
                        fill,
                      ),

                      /*
                    People — who is here and who looks after the space. Community-owned, like About,
                    and read from the space itself, like Vocabulary — see `SpacePeople.ts`.
                  */
                      tabPanel(
                        'people',
                        [
                          audienceNote('Everyone in this space sees these.', { $: 'space.canAdminister' }),
                          spacePeopleSection,
                        ],
                        fill,
                      ),

                      /*
                    Appearance — the two audiences meet here, so the group headings stay.

                    The space's defaults are what a member gets on arrival; the overrides below are
                    what *you* see instead, and change nothing for anybody else. Those are opposite
                    answers to "who sees this", one card apart, and the headings are the only thing
                    saying so.
                  */
                      tabPanel(
                        'appearance',
                        [
                          groupHeading('Everyone in this space', 'What members get when they open this space.', {
                            $: 'space.canAdminister',
                          }),
                          spaceDefaultsSection,
                          groupHeading('Just for you, here', 'Nobody else is affected by anything in this group.'),
                          personalAppearanceSection,
                        ],
                        fill,
                      ),

                      /*
                    Features — what the space runs, and what you personally see of it.

                    The first heading carries both answers at once rather than splitting each row
                    across two groups: "the community removed this" and "you hid this" are the two
                    situations a member has to tell apart, and they are only distinguishable when
                    shown together. See `moduleRow`.

                    Extraction sits under a second heading because it is not a two-answer row — it is
                    a community decision with a cost attached, and it would read as a third switch on
                    the module list otherwise.
                  */
                      tabPanel(
                        'features',
                        [
                          groupHeading('What this space has', 'Two answers per row: yours, and the community’s.'),
                          spaceViewsSection,
                          modulesSection,
                          groupHeading('Everyone in this space', 'What this space does on its own, for every member.', {
                            $: 'space.canAdminister',
                          }),
                          moduleSettingsSection,
                          callSettingsSection,
                          autoInterpretSection,
                          interpretationTargetsSection,
                          threadModeSection,
                        ],
                        fill,
                      ),

                      /*
                    Vocabulary — what this community has decided things mean.

                    The one tab that can refuse: it reads from the open dataset, so from the spaces
                    list it can only answer for the space you are already in. In the panel that
                    refusal is unreachable, since the panel is always about the open space.
                  */
                      tabPanel(
                        'vocabulary',
                        [
                          audienceNote('Everyone in this space sees these.', { $: 'space.canAdminister' }),
                          spaceVocabularySection,
                        ],
                        fill,
                      ),

                      /*
                    Workflows — the rules the space's work moves by, and who has to agree. Read from
                    the open dataset like Vocabulary, so it answers for the space you are in.
                  */
                      tabPanel(
                        'workflows',
                        [
                          audienceNote('Everyone in this space works by these.', { $: 'space.canAdminister' }),
                          workflowsSection,
                        ],
                        fill,
                      ),

                      /*
                    Status — how sync of the space is going on this device, and the log of the code
                    that syncs it. Nothing here is set; it is for finding out why a space does not
                    sync. See `SpaceStatus.ts`.
                  */
                      tabPanel('status', [spaceStatusSection], fill),
                    ],
                  },
                  // A row still loading is a space whose record the boot has not read yet — not a
                  // dataset from another app — so it waits rather than saying there is nothing here.
                  else: {
                    type: '$if',
                    props: {
                      condition: { $: 'space.loading' },
                      then: { type: 'we-skeleton', props: { height: '120px' } },
                      else: notAWeSpaceNotice,
                    },
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/** The page in Settings → Spaces & data, for whichever row was clicked. */
export const spaceSettingsPage: SchemaNode = spaceSettingsBody(routeSpaceId, [backLink, pageHeader]);
