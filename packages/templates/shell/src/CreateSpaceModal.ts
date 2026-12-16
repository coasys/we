import type { SchemaNode } from '@we/schema-shared';
import { discardGuard, field } from '@we/template-kit';

const close = { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] };

/** The sharing option the picker shows: the one chosen, or the store's default until somebody chooses. */
const chosenSharing =
  'find(weApp.spaces.sharingOptions, { value: local.sharing ? local.sharing : weApp.spaces.defaultSharing })';

/** What the space will start with: the starter chosen, or the default until somebody chooses. */
const chosenStarter =
  'local.starter ? find(weApp.spaces.starterChoices, { id: local.starter }) : first(weApp.spaces.starterChoices)';

/** A starter's name, what it says about itself and what it writes, read off `at` — a path to one. */
const starterWords = (at: string, chosen: string): SchemaNode => ({
  type: 'Column',
  props: { gap: '100', flex: '1', minWidth: '0' },
  children: [
    {
      type: 'we-text',
      props: { fontWeight: '600', color: { $: `(${chosen}) ? 'accent-text' : 'text'` } },
      children: [{ $: `${at}.name` }],
    },
    {
      type: '$if',
      props: {
        condition: { $: `${at}.description` },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [{ $: `${at}.description` }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `${at}.includes` },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [{ $: `${at}.includes` }],
        },
      },
    },
  ],
});

/**
 * Built-in bundles to set the new space up for as well, under what it starts with: unticked until
 * somebody ticks one, since a space is the community's and each adds record types and workflows.
 * Hidden where there is none to add.
 */
const alsoAdd: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.spaces.addableBundles) > 0' },
    then: {
      type: 'Column',
      props: { gap: '200', mt: '200' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Also add'] },
        {
          type: '$each',
          props: { items: { $: 'weApp.spaces.addableBundles' }, as: 'bundle' },
          children: [
            {
              type: 'Row',
              props: { gap: '300', ay: 'center' },
              children: [
                {
                  type: 'we-checkbox',
                  props: {
                    label: { $: 'bundle.name' },
                    checked: { $: 'indexOf(local.alsoAdd, bundle.id) >= 0' },
                    onChange: {
                      $setLocal: 'alsoAdd',
                      value: {
                        $: 'indexOf(local.alsoAdd, bundle.id) >= 0 ? without(local.alsoAdd, bundle.id) : concat(local.alsoAdd, [bundle.id])',
                      },
                    },
                  },
                },
                {
                  type: 'Column',
                  props: { gap: '100', flex: '1', minWidth: '0' },
                  children: [
                    { type: 'we-text', props: { fontWeight: '600' }, children: [{ $: 'bundle.name' }] },
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-muted' },
                      children: [{ $: 'bundle.description' }],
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
};

/**
 * What the space starts with, last in the form: a card naming the starter it will get, and Change to
 * choose another in place. The app's kit is chosen until somebody changes it — a space made in Coasys
 * is meant to be a Coasys space — but a space is the community's, so the choice is shown rather than
 * made silently, and an empty space is always there. Hidden where that is all there is.
 */
const starterChoice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.spaces.starterChoices) > 1' },
    then: {
      type: 'Column',
      props: { gap: '200', mt: '200' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Starts with'] },
        {
          type: '$if',
          props: {
            condition: { $: '!local.choosingStarter' },
            then: {
              type: 'Row',
              props: {
                gap: '300',
                ay: 'center',
                p: '300',
                r: 'surface',
                bg: 'accent-soft',
                border: '1px solid accent-border',
              },
              children: [
                { type: 'we-icon', props: { name: { $: `(${chosenStarter}).icon` }, color: 'accent-text' } },
                starterWords(`(${chosenStarter})`, 'true'),
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    text: 'Change',
                    label: 'Change what the space starts with',
                    onClick: { $setLocal: 'choosingStarter', value: true },
                  },
                },
              ],
            },
            // Every option as a card of its own, the chosen one drawn as the card above was; choosing
            // one closes the list, so choosing the same one again is how to leave it unchanged.
            else: {
              type: 'Column',
              props: { gap: '200' },
              children: [
                {
                  type: '$each',
                  props: { items: { $: 'weApp.spaces.starterChoices' }, as: 'choice' },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        variant: 'bare',
                        width: '100%',
                        onClick: [
                          { $setLocal: 'starter', value: { $: 'choice.id' } },
                          { $setLocal: 'choosingStarter', value: false },
                        ],
                      },
                      children: [
                        {
                          type: 'Row',
                          props: {
                            gap: '300',
                            ay: 'center',
                            p: '300',
                            r: 'surface',
                            width: '100%',
                            bg: { $: `choice.id == (${chosenStarter}).id ? 'accent-soft' : 'surface'` },
                            border: {
                              $: `choice.id == (${chosenStarter}).id ? '1px solid accent-border' : '1px solid border'`,
                            },
                          },
                          children: [
                            {
                              type: 'we-icon',
                              props: {
                                name: { $: 'choice.icon' },
                                color: { $: `choice.id == (${chosenStarter}).id ? 'accent-text' : 'text-muted'` },
                              },
                            },
                            starterWords('choice', `choice.id == (${chosenStarter}).id`),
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
    },
  },
};

/**
 * Forgets a server choice, for when the control it was made in goes away. A typed address that does
 * not parse would otherwise keep `formValid()` false from a field nobody can see.
 */
const forgetServer = [
  { $setLocal: 'server', value: '' },
  { $setLocal: 'customServer', value: '' },
];

/**
 * Written out rather than through `formModal`, because this is the validating form — a `required`
 * rule on the name and a `$touch: '$all'` submit guard, which is deliberately a different shape
 * from the precondition forms the fragment covers.
 *
 * It does take the fragment's guard, though. Everything below is work somebody did: a name, a
 * description, a cover image and an avatar they picked and cropped, possibly a location. All of it
 * went on a click anywhere outside the sheet.
 */
const guard = discardGuard({
  /*
    Anything filled in at all. `access` and `discovery` are excluded on purpose: they have defaults
    and a picker, so they are set from the first frame, and including them would make the guard fire
    on a form nobody has touched — which is the failure mode that teaches people to click through it.
  */
  dirty: {
    $: 'local.name || local.description || local.avatar || local.coverImage || local.location || local.customServer',
  },
  close,
  title: 'Discard this space?',
  body: 'The name, description and images you have entered will be lost. The space has not been created yet.',
  discardLabel: 'Discard',
});

export const createSpaceModal = {
  type: 'we-modal',
  props: { size: 'md', close: guard.close },
  $localState: {
    name: {
      type: 'string',
      initial: '',
      validate: [{ rule: 'required', message: 'Name is required' }],
    },
    description: { type: 'string', initial: '' },
    access: { type: 'string', initial: 'shared' },
    discovery: { type: 'string', initial: 'hidden' },
    avatar: { type: 'file', initial: null },
    coverImage: { type: 'file', initial: null },
    location: { type: 'object', initial: null },
    sharing: { type: 'string', initial: '' },
    /*
      Which server a server option syncs through: '' for the option's default, one of its servers,
      or 'custom' for the address in `customServer`. Empty rather than the default copied in, for
      the same reason as `sharing`: the options may not have loaded when the modal opens.
    */
    server: { type: 'string', initial: '' },
    /*
      Empty passes, so the rule only judges an address somebody typed; an empty one with 'custom'
      chosen is refused at submit. `parseServerUrl` in the store is the full check — this pattern is
      what can say so beside the field.
    */
    customServer: {
      type: 'string',
      initial: '',
      validate: [
        {
          rule: 'pattern',
          value: '^$|^https?://[^\\s/?#]+([/?#]\\S*)?$',
          message: 'Enter an address starting with https:// or http://',
        },
      ],
    },
    /*
      The starter chosen: '' for the default, read through `chosenStarter`, for the same reason as
      `sharing` — what the store offers may not have settled when the modal opens.
    */
    starter: { type: 'string', initial: '' },
    choosingStarter: { type: 'boolean', initial: false },
    // The ids of the built-in bundles ticked under "Also add".
    alsoAdd: { type: 'array', initial: [] },
    submitting: { type: 'boolean', initial: false },
    ...guard.localState,
  },
  children: [
    /*
      The header slot, not an ordinary first child. Two things follow from it, and this modal was
      missing both: the title stays put while a form this tall scrolls, and `we-modal`'s
      `aria-labelledby="modal-title"` points at the header slot — so with nothing in it a screen
      reader announced "dialog" and stopped, which says somebody is trapped without saying what in.
      `confirmModal` and `formModal` both slot their titles; this form is written out by hand and
      was the one that did not.
    */
    { type: 'we-text', props: { variant: 'heading-md' }, slot: 'header', children: ['Create a New Space'] },

    /*
      Cover and avatar, arranged the way the space header this is composing arranges them: the
      banner, and the avatar cut out of its bottom-left corner.

      It was a *centred* avatar, which is the one arrangement neither the space header nor the
      profile page uses — and which sat over a form whose every other row is left-aligned, so the
      top of the sheet and the rest of it disagreed about where things start.

      Their own box, with no gap. The modal's own `gap: 500` sits between its children, so a
      negative margin here is measured against the cover *plus* those 24px — which is how the
      offset came to be spelled `-85px`: half of a 120px avatar, less the gap, arrived at by
      tuning until it looked right rather than by saying what it was. In here `-60px` means half.
    */
    {
      type: 'Column',
      props: { gap: '0' },
      children: [
        {
          type: 'EditableImage',
          props: {
            src: { $: 'local.coverImage' },
            alt: 'Cover image',
            fit: 'cover',
            width: '100%',
            /*
              No height: the tile takes its shape from `aspect`, so the box and the crop are the
              same 4:1 at every modal width. A fixed height could only be right at one of them — and
              at the width this sheet actually is, 160px worked out to 3.4:1, so `fit: cover` was
              re-cropping the sides of what somebody had just framed in the crop step.
            */
            aspect: 4 / 1,
            /*
              Inset inside a modal that has its own radius, so square corners here read as a
              mismatch. `surface` rather than `media`: both follow the theme's surface group and
              differ only in what they fall back to when a theme sets nothing. `media` is square,
              which is right for the full-bleed banners on the space header and the profile page
              and wrong for a box sitting inside a rounded sheet. This is `Card`'s rounding, under
              the name `Card` now uses for it.
            */
            r: 'surface',
            placeholderIcon: 'panorama',
            uploadLabel: 'Cover image',
            editLabel: 'Change cover image',
            onImageChange: { $setLocal: 'coverImage', value: { $: 'event' } },
          },
        },
        {
          /*
            Half of the avatar's own height, so the overlap says what it is rather than being a
            number that looked right once.
          */
          type: 'Row',
          props: { mt: '-60px', ml: '800' },
          children: [
            {
              type: 'EditableImage',
              props: {
                src: { $: 'local.avatar' },
                alt: 'Space avatar',
                fit: 'cover',
                /*
                  88px, not 120px. Against a banner this size the larger disc was carrying about
                  twice the weight it carries anywhere else — 75% of the cover's height, where the
                  space header is 40% and the profile page 60% — which is what made it read as
                  floating on the sheet rather than as sitting in a header. It also left a 60px
                  band below the cover with nothing in it but the bottom of the avatar.
                */
                width: '120px',
                height: '120px',
                r: 'avatar',
                /*
                  The sheet's own colour, which is what makes this read as a disc punched out of
                  the banner rather than as a disc sitting on top of it.

                  It was `--we-ring-color` — the *focus* colour, painted permanently. A control
                  wearing the focus colour at rest is saying something untrue about itself, and it
                  says it right next to a form where the real focus ring means something.
                */
                ring: '0 0 0 4px var(--we-role-surface)',
                placeholderIcon: 'image',
                uploadLabel: 'Space image',
                editLabel: 'Change space image',
                fontSize: '200',
                onImageChange: { $setLocal: 'avatar', value: { $: 'event' } },
              },
            },
          ],
        },
      ],
    },

    /*
      Name — validated, but judged on submit rather than on blur.

      `touchOnBlur` fired "Name is required" at somebody who had clicked into the field and back
      out of it without typing, which is a report about a form nobody has finished rather than a
      mistake anybody made — and it left the field wearing the danger ring on the way back in. The
      submit guard below already touches everything, so the error still arrives, on the click that
      was actually refused. Same shape as the account-creation form in BootScreen.
    */
    field({ name: 'name', label: 'Name', placeholder: 'Space name...', validated: true }),

    // Description
    /*
      A textarea, at two rows. A description is prose and an input is one line, so anything past a
      short phrase scrolled sideways inside a field with no sign there was more of it. Two rows
      rather than the default three: enough to show that it wraps, without a box that looks like it
      is asking for a paragraph.
    */
    field({
      name: 'description',
      label: 'Description',
      placeholder: 'Description (optional)',
      control: 'textarea',
      props: { rows: 2 },
    }),

    // Location picker
    {
      type: 'Column',
      props: { gap: '400' },
      children: [
        {
          type: 'we-form-field',
          props: { label: 'Space location' },
          children: [
            {
              type: 'we-location-picker',
              props: {
                latitude: { $: 'local.location.latitude' },
                longitude: { $: 'local.location.longitude' },
                placeholder: 'Pin your space on the globe…',
                onChange: { $setLocal: 'location', value: { $: 'event.detail' } },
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
              props: { gap: '400' },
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
                        onInput: { $setLocal: 'location', merge: { city: { $: 'event.detail' } } },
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
                        onInput: { $setLocal: 'location', merge: { country: { $: 'event.detail' } } },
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

    // Access toggle (Personal vs Shared)
    {
      type: 'Row',
      props: { gap: '300', ay: 'center' },
      children: [
        {
          type: 'Column',
          props: { gap: '100', flex: '1' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'body', fontWeight: 'medium' },
              children: [{ $: "local.access == 'shared' ? 'Shareable space' : 'Personal space'" }],
            },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                { $: "local.access == 'shared' ? 'Joinable by anyone with the link' : 'Only visible to you'" },
              ],
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            checked: { $: "local.access == 'shared'" },
            labelOff: 'Personal',
            labelOn: 'Shared',
            onChange: [
              {
                $if: {
                  condition: { $: 'event.detail' },
                  then: { $setLocal: 'access', value: 'shared' },
                  else: { $setLocal: 'access', value: 'personal' },
                },
              },
              {
                $if: {
                  condition: { $: '!event.detail' },
                  then: [{ $setLocal: 'discovery', value: 'hidden' }, ...forgetServer],
                },
              },
            ],
          },
        },
      ],
    },

    /*
      How the space syncs (its link language) — shown when creating a shared space and there is a
      choice to make. Until somebody picks, it shows the store's default live rather than a copy
      taken when the switch flipped, which would stay empty if the templates had not loaded by then.
      The description follows the selection, so what each choice means is read where it is made —
      a hover tooltip would be missed, and absent on a touchscreen.

      Titled like the toggles beside it rather than as a we-form-field: these rows are choices about
      the space, not fields of it, and a form-field's label is the smaller size the name and
      description above use. The select carries the title as its accessible name, which the
      form-field would otherwise have given it.
    */
    {
      type: '$if',
      props: {
        condition: { $: "local.access == 'shared' && count(weApp.spaces.sharingOptions) > 1" },
        then: {
          type: 'Column',
          props: { gap: '200' },
          children: [
            {
              type: 'Column',
              props: { gap: '100' },
              children: [
                {
                  type: 'we-text',
                  props: { variant: 'body', fontWeight: 'medium' },
                  children: ['How this space syncs'],
                },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: [
                    {
                      $: `${chosenSharing}.description`,
                    },
                  ],
                },
              ],
            },
            {
              type: 'we-select',
              props: {
                label: 'How this space syncs',
                value: { $: 'local.sharing ? local.sharing : weApp.spaces.defaultSharing' },
                options: { $: 'weApp.spaces.sharingOptions' },
                onChange: [{ $setLocal: 'sharing', value: { $: 'event.detail' } }, ...forgetServer],
              },
            },
          ],
        },
      },
    },

    /*
      Which server a server option syncs through: the backend's suggestions, default first, or an
      address typed in. Its own row rather than more entries in the picker above, because it is a
      second question that only one kind of answer to the first one asks — and shown even when that
      picker is not, for a deployment whose only option is a server.
    */
    {
      type: '$if',
      props: {
        condition: { $: `local.access == 'shared' && count(${chosenSharing}.servers) > 0` },
        then: {
          type: 'Column',
          props: { gap: '200' },
          children: [
            {
              type: 'Column',
              props: { gap: '100' },
              children: [
                {
                  type: 'we-text',
                  props: { variant: 'body', fontWeight: 'medium' },
                  children: ['Link server'],
                },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: ['Every member of the space syncs through this server.'],
                },
              ],
            },
            {
              type: 'we-select',
              props: {
                label: 'Link server',
                value: { $: `local.server ? local.server : first(${chosenSharing}.servers).value` },
                options: { $: `${chosenSharing}.servers` },
                onChange: { $setLocal: 'server', value: { $: 'event.detail' } },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: "local.server == 'custom'" },
                then: {
                  type: 'we-form-field',
                  key: 'customServer',
                  props: {
                    label: 'Server address',
                    error: {
                      $: "touched('customServer') && !local.customServer ? 'Enter the server’s address' : error('customServer')",
                    },
                  },
                  children: [
                    {
                      type: 'we-input',
                      props: {
                        type: 'url',
                        placeholder: 'https://link.example.org',
                        value: { $: 'local.customServer' },
                        onInput: { $setLocal: 'customServer', value: { $: 'event.detail' } },
                      },
                    },
                  ],
                },
              },
            },
          ],
        },
      },
    },

    // Discovery toggle (Hidden vs Listed)
    {
      type: 'Column',
      props: { gap: '200' },
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center' },
          children: [
            {
              type: 'Column',
              props: { gap: '100', flex: '1' },
              children: [
                {
                  type: 'we-text',
                  props: { variant: 'body', fontWeight: 'medium' },
                  children: [{ $: "local.discovery == 'listed' ? 'Listed in Global Discovery' : 'Unlisted'" }],
                },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint' },
                  children: [
                    {
                      $: "local.discovery == 'listed' ? `Appears on the ${appearance.brand.name} discovery globe` : 'Not shown in global discovery'",
                    },
                  ],
                },
              ],
            },
            {
              type: 'we-switch',
              props: {
                checked: { $: "local.discovery == 'listed'" },
                disabled: { $: "!(local.access == 'shared') || !weApp.spaces.globalDataset" },
                labelOff: 'Hidden',
                labelOn: 'Public',
                onChange: [
                  {
                    $if: {
                      condition: { $: 'event.detail' },
                      then: { $setLocal: 'discovery', value: 'listed' },
                      else: { $setLocal: 'discovery', value: 'hidden' },
                    },
                  },
                ],
              },
            },
          ],
        },

        // Hint shown when global space not yet joined
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.spaces.globalSpaceConfigured && !weApp.spaces.globalDataset' },
            then: {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                /*
                  Both at `text-muted`, and the icon coloured at all — it had no `color`, so it
                  inherited full-strength `text` and sat next to a faint line as the loudest thing
                  in the row.

                  `text-muted` rather than `text-faint` for the pair. Faint is tertiary — the
                  documented use is placeholders, disabled labels and decorative icons — and this
                  line explains why the control above it is disabled and what to do about it. It is
                  one of the few things in the sheet somebody actually has to read, and it was the
                  quietest.
                */
                { type: 'we-icon', props: { name: 'info', size: 'sm', color: 'text-muted' } },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-muted' },
                  children: [{ $: '`Join the ${appearance.brand.name} discovery space to list your space globally.`' }],
                },
              ],
            },
          },
        },

        starterChoice,
        alsoAdd,
      ],
    },

    /*
      Action buttons — pinned in the footer slot, so Create Space is reachable without scrolling to
      the bottom of a form that is taller than the sheet. `ax: 'end'` is the house convention and
      the one every other modal uses; the slot supplies the modal's own gap, so the `mt` this
      carried would now double-space it.
    */
    {
      type: 'Row',
      slot: 'footer',
      props: { gap: '300', ax: 'end' },
      children: [
        {
          type: 'we-button',
          // Guarded like the backdrop — one way out of the modal, not two that disagree.
          props: { variant: 'soft', text: 'Cancel', onClick: guard.close },
        },
        {
          type: 'we-button',
          props: {
            text: 'Create Space',
            height: '40px',
            loading: { $: 'local.submitting' },
            disabled: { $: 'local.submitting' },
            onClick: [
              { $touch: '$all' },
              { $setLocal: 'submitting', value: true },
              {
                $if: {
                  // A typed address is judged by its rule; 'custom' with nothing typed, here.
                  condition: { $: "formValid() && (local.server != 'custom' || local.customServer)" },
                  then: {
                    $invoke: 'weApp.spaces.createSpace',
                    args: [
                      { $: 'local.name' },
                      { $: 'local.description' },
                      { $: 'local.access' },
                      { $: 'local.discovery' },
                      { $: 'local.avatar' },
                      { $: 'local.coverImage' },
                      { $: 'local.location' },
                      { $: 'local.sharing' },
                      { $: "local.server == 'custom' ? local.customServer : local.server" },
                      { $: 'local.starter' },
                      { $: 'local.alsoAdd' },
                    ],
                    // Into the space just made, as joining one does: making it was a step towards using it.
                    onSuccess: [
                      { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] },
                      { $invoke: 'navigation.navigateToSpace', args: [{ $: 'result' }] },
                    ],
                    onFinally: [{ $setLocal: 'submitting', value: false }],
                  },
                  else: { $setLocal: 'submitting', value: false },
                },
              },
            ],
          },
        },
      ],
    },
    guard.node,
  ],
};

/**
 * The modal, gated on the shell flag — registered as chrome so it exists once, wherever it is
 * opened from. See `shellStore.createSpaceOpen`.
 */
export const createSpaceModalMount: SchemaNode = {
  type: '$if',
  props: { condition: { $: 'weApp.chrome.createSpaceOpen' }, then: createSpaceModal },
};
