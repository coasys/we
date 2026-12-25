import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';
import { field } from '@we/template-kit';

import { aiForms, aiModelsSection, aiSetupFlow, aiSetupHeading, modelAdminError } from './AiSettings.schema.ts';
import { brandMark } from './brandMark';

/**
 * A scale step, rotated off the primary hue.
 *
 * Reads the *palette* step and changes only the hue, which is what the pre-OKLCH version did:
 * `hsl(primary-hue ± 25, saturation, lightness-N)` names the same saturation and lightness the step
 * itself is built from, so the sweep was always the step, turned. Restating it as literal numbers
 * lost that — the chroma got a damping factor (0.15 and 0.31) chosen by eye to imitate the old
 * appearance, and it undershot by a lot: step 200 rotated came out `rgb(70,51,81)`, a grey mauve,
 * where the original is `rgb(78,36,107)`. Hence a sign-in screen that read as washed-out grey rather
 * than deep purple.
 *
 * Reading `from` the palette variable also inherits the ramp, the chroma taper and the per-hue
 * normalisation, so a theme that moves its polarity, range or saturation moves this with it — none
 * of which a hand-built `oklch()` tracks.
 *
 * The fields are made soft by `bgImageOpacity` at the call site, not by weakening the colour. That
 * is the difference between a pale colour and a strong one at low opacity, and only the second one
 * still looks like the theme.
 */
/** A form field that keeps room for its error line, so an error arriving moves nothing. */
const withReservedError = (node: SchemaNode): SchemaNode => ({
  ...node,
  props: { ...node.props, reserveError: true },
});

const sweep = (step: '100' | '200', hueOffset: string) =>
  `oklch(from var(--we-color-accent-${step}) l c calc(h ${hueOffset}))`;

/**
 * The boot screen: the four states a session can be in before the app is usable.
 *
 * Modelled on an OS sign-in screen, because that is the thing it actually is — pick an account,
 * prove it, or make a new one. `initialising` and `login` are the common paths; `createAgent` and
 * `finishing` are the first run through a given account.
 *
 * Copy says "account" throughout, never "agent". Internally the two differ (an account is the
 * directory, the agent is the DID inside it), but making a user hold that distinction means they
 * create an account and are then asked to set up its agent — two words for one act. "Agent" is
 * kept for AD4M protocol objects that genuinely are not accounts, like a peer in the trusted list.
 *
 * Account controls are gated on `weApp.session.canManageAccounts`, which is false on web: a browser
 * tab has no directories to keep accounts in, and Coasys Connect already owns which executor it
 * talks to. The unlock form is identical either way, so web loses the switcher and nothing else.
 *
 * Two rules govern most of what follows, and both have been rediscovered the hard way more than
 * once:
 *
 * 1. Anything that should survive a change of boot state must be rendered *above* the boot-state
 *    branches. They are sibling `$if`s, so a node inside one is torn down and rebuilt at every
 *    boundary — which reads as a flicker even when the content either side is identical.
 *
 * 2. Ask the account, not the host. `weApp.session.activeAccount` is seeded from a session cache on
 *    the first frame, so anything keyed on it draws immediately after a reload or a switch.
 *    `accountsLoaded` waits for IPC and belongs only to `isFirstRun`, where a stale cache must
 *    never be allowed to trigger a welcome.
 */

/**
 * The boot background: the logo's own hue sweep, centred and made pale.
 *
 * The same `primary-hue ± 25` sweep as `--we-gradient-accent` (the mark, the gradient buttons),
 * turned radial — so the screen and the logo are lit by one idea rather than two.
 *
 * Lightness is what differs, and must: at 500 the sweep is a saturated mid-tone, right for a 38px
 * mark and unreadable behind a form. Built from the scale step rather than from literal numbers, so
 * a theme that moves its primary hue, polarity or saturation moves this with it.
 *
 * `circle` rather than the default ellipse, so it does not stretch with the window's aspect.
 */
export const hueSweepBackground = [
  'radial-gradient(circle at 50% 50%,',
  // Neutral at both ends, colour in between — so the sweep is a ring rather than a wash. The
  // content sits in the clear core, and the hue travels through a band that never passes under it.
  'var(--we-color-neutral-0) 0%,',
  // The sweep is squeezed into the middle of the radius rather than spanning it. Two stops can
  // travel the hue or land on a colour, not both; four buy a clean start and a clean finish.
  `${sweep('100', '+ 25')} 40%,`,
  `${sweep('100', '- 25')} 60%,`,
  // Named rather than `transparent`. Identical here, since `bg` beneath is the same token — but it
  // says what it means and does not depend on what happens to be painted under it.
  'var(--we-color-neutral-0) 80%)',
].join(' ');

/**
 * One large soft field. `at` is the knob — the rest rarely needs touching.
 *
 * Falls off to `transparent`, not `neutral-0`: these overlap, and an opaque neutral edge would
 * paint white over whatever is beneath, turning soft overlaps into hard crescents.
 */
const blob = (at: string, size: string, hueOffset: string) =>
  [`radial-gradient(${size} at ${at},`, `${sweep('200', hueOffset)} 0%,`, 'transparent 70%)'].join(' ');

/**
 * The alternative to `hueSweepBackground`: a few large fields placed by hand rather than one
 * concentric sweep.
 *
 * Larger than they look like they need to be: a field smaller than the frame reads as a spot with
 * its own edge, and the gaps between spots become the shape you see. Each takes a different point
 * in the logo's hue range, so moving one relocates a colour rather than introducing one.
 */
export const blobBackground = [
  blob('24% 26%', '65% 60%', '+ 25'),
  blob('80% 34%', '60% 55%', '- 25'),
  blob('52% 88%', '70% 60%', '+ 0'),
].join(', ');

/**
 * The signed-in-as chip, the way an OS sign-in screen leads.
 *
 * Takes a store *path* rather than a name, so the picture and the name always come from the same
 * account — bound separately, a switch showed the target's name above the previous account's face.
 *
 * Falls back to initials. The cached picture exists because this screen renders while the agent is
 * *locked*: the real one lives inside the encrypted store.
 */
function accountBadge(account: string): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'group', ax: 'center' },
    children: [
      {
        type: 'we-avatar',
        props: {
          image: { $: `${account}.avatar` },
          initials: { $: `${account}.name` },
          size: '3000',
          bg: 'accent-soft',
        },
      },
      {
        type: 'we-text',
        props: { variant: 'heading-sm', fontWeight: 'regular', minHeight: '28px' },
        children: [{ $: `${account}.name` }],
      },
    ],
  };
}

/** Shared error line for account operations — one slot, wherever the failure happened. */
const accountError: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.error' },
    then: {
      type: 'we-alert',
      props: { tone: 'danger', maxWidth: '320px' },
      children: [{ $: 'weApp.session.error' }],
    },
  },
};

/**
 * The WE mark in the top-left corner.
 *
 * Deliberately the same geometry as the sidebar's header slot (`Sidebar.schema.ts`) — an 80x80 box
 * holding the mark at 38px — because the sidebar is fixed at the origin with no padding of its own,
 * so both put the wordmark in the same place. The boot screen leaves by cross-fading, and matching
 * position means the logo holds still through it. Keep the two in step if either moves.
 *
 * Inert by choice: the About page is reachable from inside the app, and a mark that acts on one
 * screen and not the next reads as broken rather than as restraint.
 */
const logoCorner: SchemaNode = {
  type: '$if',
  props: {
    // Hidden only while the splash is up, which puts the mark in the centre — two copies is one too
    // many. `activeAccount` is also absent on a genuine first run, before anything is cached, which
    // is exactly when the splash wants the centre to itself.
    condition: {
      $: "weApp.session.activeAccount && !(weApp.session.isFirstRun && session.signInStep == 'starting')",
    },
    then: {
      type: 'Column',
      props: { position: 'absolute', top: '0', left: '0', width: '80px', height: '80px', ax: 'center', ay: 'center' },
      children: [brandMark({ width: '38px', height: '38px', gradient: 'accent' })],
    },
  },
};

/**
 * The whole screen on a first run, while the executor starts.
 *
 * Nothing but the mark, a word and a spinner: there is no account to name and nowhere else to go,
 * so any other chrome would be answering a question nobody asked. The mark takes the centre because
 * this is the one moment the app has nothing else to say, and returns to its corner with the form.
 */
const firstRunSplash: SchemaNode = {
  type: 'Column',
  props: { gap: '600', ax: 'center' },
  children: [
    brandMark({ width: '150px', height: '75px', gradient: 'accent', wordmark: true }),
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', height: '40px' },
      children: [
        { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
        { type: 'we-text', props: { fontSize: '400', color: 'text-muted' }, children: ['Loading...'] },
      ],
    },
  ],
};

/**
 * The other accounts, pinned to the bottom-left corner.
 *
 * The Windows shape: the account being signed in to owns the centre of the screen and the others
 * sit in a corner, small and quiet, so the primary action is uncontested. macOS and ChromeOS give
 * every account equal weight in a centred row instead — which discards the hierarchy this screen
 * already has, and looks sparse with only one other account.
 *
 * Rows rather than columns: a name reads faster beside its picture than under it, and a stack of
 * rows in a corner grows downward without pushing anything else around.
 *
 * The create tile is hidden while the active account is still being set up — offering "new account"
 * beside the form that is itself creating one is incoherent. Switching away stays available, because
 * a freshly created account boots into an empty directory and lands on setup; without a way back an
 * accidental create traps you there.
 *
 * Deliberately carries no positioning of its own, and no gate of its own: the caller anchors it to
 * the corner and decides whether it is shown. Both belong outside because the caller fades it, and
 * a transitioning `$if` renders its content inside a wrapper div — so anything this node did about
 * position would be done relative to that wrapper rather than to the window. See `switcherCorner`.
 */
function accountSwitcher(): SchemaNode {
  const tile = (label: string | SchemaNode | ExpressionToken, avatar: SchemaNode, onClick: SchemaProp): SchemaNode => ({
    type: 'we-button',
    // Deliberately not disabled mid-switch: the fade out and back is its own flicker, and switching
    // again is a reasonable thing to want. The store handles it.
    props: { variant: 'bare', ax: 'start', p: '300', hoverProps: { bg: 'surface-hover' }, onClick },
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [avatar, { type: 'we-text', props: { fontSize: '300', truncate: true }, children: [label] }],
      },
    ],
  });

  return {
    type: 'Column',
    children: [
      // Failures from switching or creating surface here, beside the controls that cause them
      // — there is nowhere else on this screen that account errors belong.
      accountError,
      {
        type: '$each',
        props: {
          // Everyone but the account signed in to — that one is the badge in the centre — and
          // only accounts somebody has set up. One with no identity is not a destination:
          // switching to it lands straight back on the setup form.
          items: { $: 'filter(weApp.session.accounts, { active: false, hasAgent: true })' },
          as: 'account',
        },
        children: [
          tile(
            { $: 'account.name' },
            {
              type: 'we-avatar',
              props: {
                image: { $: 'account.avatar' },
                initials: { $: 'account.name' },
                size: 'lg',
                bg: 'accent-soft',
              },
            },
            { $invoke: 'weApp.session.switchAccount', args: [{ $: 'account.id' }] },
          ),
        ],
      },
      {
        type: '$if',
        props: {
          // Not while the active account is still being set up: it would offer the action
          // already under way. Reading the account rather than the boot state means it appears
          // the moment a switch is chosen, before the restart.
          condition: { $: 'weApp.session.activeAccount.hasAgent' },
          // Straight through, no confirmation. The step it replaced restated the button it was
          // reached from and asked again, and the action is undone in one click from this same
          // corner.
          then: tile(
            'New account',
            // `surface` rather than the `accent-soft` its siblings wear: this is the secondary
            // action and should be quieter. Not `surface-sunken`, which is what the boot screen's
            // own ground is painted — the disc was the same colour as the thing behind it.
            { type: 'we-avatar', props: { icon: 'plus', size: 'lg', bg: 'surface' } },
            { $invoke: 'weApp.session.createAccount' },
          ),
        },
      },
    ],
  };
}

/**
 * The heading a first run opens with, in place of an account badge.
 *
 * The line of orientation is about *where the account lives* rather than what to do next — the
 * question a local-first app raises and a cloud one does not, and what makes someone comfortable
 * typing a password into something they met ten seconds ago. The form below says the rest: a name,
 * a picture and a password *is* what an account is here.
 */
const welcomeHeading: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', ax: 'center', maxWidth: '420px' },
  children: [
    { type: 'we-text', props: { variant: 'heading-lg', color: 'accent-text' }, children: ['Welcome'] },
    {
      type: 'we-text',
      props: { fontSize: '500', color: 'text-muted', textAlign: 'center' },
      children: ['Create an account to get started.'],
    },
    {
      type: 'we-text',
      props: { color: 'text-muted', textAlign: 'center' },
      children: [
        'Your name and picture are public. The rest stays on this device unless you add it to a shared space.',
      ],
    },
  ],
};

/**
 * The neutral wait, before the host has said which kind of machine this is.
 *
 * Deliberately wordless: until the host answers, the screen cannot tell a first run from a
 * returning user, and every label it could show is a guess. Only reached with nothing cached.
 */
const neutralWait: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', height: '40px' },
  children: [{ type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } }],
};

/**
 * The wait while room is being made for a new account, on either side of the restart.
 *
 * "Preparing", not "Creating": nothing about an identity exists yet. What is happening is an empty
 * directory being scaffolded and the data layer being restarted against it — the account itself is
 * created by the form this leads to, which is why claiming otherwise here read as the app having
 * already done the thing it then asked you for.
 *
 * Deliberately nameless: a new account holds no identity, so its name is the host's placeholder and
 * it has no picture — a badge there is a placeholder dressed as a person. The same words on both
 * sides of the restart mean it is not a change of subject.
 */
const creatingAccountState: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center' },
  children: [
    { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
    { type: 'we-text', props: { color: 'text-muted' }, children: ['Preparing new account...'] },
  ],
};

function startingState(account: string): SchemaNode {
  return {
    type: '$if',
    props: {
      // Rule 2 at the top of this file: the cache answers this on the first frame, and it carries
      // the switch target already marked active.
      condition: { $: 'weApp.session.activeAccount.hasAgent' },
      then: knownAccountState(account),
      else: {
        type: '$if',
        props: {
          condition: { $: 'weApp.session.isFirstRun' },
          // Fades in around the wordless spinner rather than replacing it. This only animates
          // because the condition is false at mount: `ConditionalRenderer` captures `startVisible`
          // at creation and skips the transition entirely when it is already true.
          enterTransition: { type: 'fade', duration: 300 },
          then: firstRunSplash,
          else: {
            type: '$if',
            props: {
              // An account we know about that holds no identity: being created, mid-restart.
              condition: { $: 'weApp.session.activeAccount' },
              then: creatingAccountState,
              // Nothing known at all — a first-ever launch, or storage cleared. Wordless, because
              // every label here would be a guess, which is what once flashed a deleted account's
              // name on a wiped machine.
              else: neutralWait,
            },
          },
        },
      },
    },
  };
}

/**
 * The returning-user wait: whose account this is, and that it is being opened.
 *
 * "Loading account", not "Signing in" — no password has been entered on either path — and not
 * "Starting", which sounds like it means the app. The badge says which account; this says why the
 * wait. Rendered on both sides of a switch, which is what makes the reload invisible.
 */
function knownAccountState(account: string): SchemaNode {
  return {
    type: 'Column',
    props: { gap: '600', ax: 'center' },
    children: [
      // Gated on `canManageAccounts` — known synchronously from the platform adapter — rather than
      // on the account itself, which arrives over IPC a few frames later. Gating on the account
      // meant the badge was absent on the first frames after a reload and then appeared, resizing
      // everything under it. Here the slot exists from the start and only its contents fill in.
      {
        type: '$if',
        props: {
          condition: { $: 'weApp.session.canManageAccounts' },
          then: accountBadge(account),
        },
      },
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center', height: '40px' },
        children: [
          { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
          { type: 'we-text', props: { color: 'text-muted' }, children: ['Loading account...'] },
        ],
      },
    ],
  };
}

/** The unlock form: the account you are signing in to, and the password for it. */
const unlockForm: SchemaNode = {
  type: 'Column',
  props: { gap: '600', ax: 'center' },
  children: [
    // The account chip when the host knows about accounts; the generic heading otherwise, so web
    // is not left with an unexplained lock icon.
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.session.activeAccount' },
        then: accountBadge('weApp.session.activeAccount'),
        else: {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'key', color: 'accent-text' } },
            {
              type: 'we-text',
              props: { variant: 'heading-sm', fontWeight: 'regular' },
              children: ['Sign in'],
            },
          ],
        },
      },
    },
    {
      type: 'we-form-field',
      props: {
        // `passwordLabel` and `unlockLabel` are the part's inputs (`host.signIn.form`): WE's words
        // unless the screen placing it gives its own. An empty label draws none.
        label: { $: 'passwordLabel' },
        error: { $: "weApp.session.passwordError ? 'Incorrect password' : weApp.session.loginError" },
        // The row's own width, so a long reason wraps under it instead of widening the form.
        maxWidth: '320px',
      },
      children: [
        // Field and submit on one row — the shape an OS sign-in uses when there is exactly one
        // thing to type and one thing to do with it. Deliberately NOT the `field` fragment: the
        // fragment renders a lone control, and collapsing this row to one lost the Login button,
        // the Enter handler and the error wiring — nothing could call weApp.session.unlock at all.
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            /*
              The host's field, not a `we-input`: what is typed here never becomes template state,
              so a screen that redraws this one cannot keep or forward it. See `CredentialField`.
            */
            {
              type: 'CredentialField',
              props: {
                purpose: 'unlock',
                width: '220px',
                placeholder: 'Password...',
                // Editing the password retracts the verdict on it. "Incorrect password" is about
                // the string that was submitted, so it has nothing to say about the one being
                // typed to replace it — left up, it reads as a running judgement of the new one.
                onEdit: { $invoke: 'weApp.session.clearPasswordError' },
                // Enter only fires with something typed, so an empty field cannot reach the
                // executor and come back as "Incorrect password" for a password never entered.
                onSubmit: { $invoke: 'weApp.session.unlock' },
              },
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                // Gated on the value, not on a validation rule. There is nothing to submit until
                // something is typed, which is a precondition rather than a judgement — and the
                // OS sign-in screens this follows all hold the button until there is.
                disabled: { $: '!weApp.session.credentialEntered' },
                loading: { $: 'weApp.session.loginLoading' },
                onClick: { $invoke: 'weApp.session.unlock' },
              },
              children: [{ $: 'unlockLabel' }],
            },
          ],
        },
      ],
    },
  ],
};

/**
 * From clicking "Create account" until the app appears.
 *
 * One state, though it spans two phases: `createAgent` generates the keys, then the name and
 * picture are published. That seam is where the agent starts existing, which is meaningful to the
 * code and meaningless to whoever clicked.
 *
 * The step covers the span without a gap (see `settingUp` in `signInStep.ts`): on failure it goes
 * back to `create`, so the form returns carrying its error. Hoisted per rule 1.
 */
const settingUpState: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep == 'settingUp'" },
    then: {
      type: 'Row',
      props: { gap: 'peers', ay: 'center' },
      children: [
        { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
        { type: 'we-text', children: ['Setting up your account...'] },
      ],
    },
  },
};

/**
 * A first run's last step: where the new account's AI runs. Asked once the identity exists and its
 * profile is published, while the app waits behind this screen — and only where there is something
 * to choose (`modelAdminStore.openAiStep`): a node with a model already, or a connection that may not
 * change the node's AI, goes straight on to the app.
 *
 * The choice and what each answer opens are the AI settings' own (`aiSetupFlow`), so the step and
 * Settings cannot ask two different questions. The cards are those this connection can act on —
 * "Local" only where it may install on this computer — and Skip is always there. Wider
 * than the other steps, since it holds a plan and a list of servers, and scrolled inside itself so
 * its buttons stay in reach on a short window.
 */
const aiSetupStep: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep == 'setUpAi'" },
    enterTransition: { type: 'fade', duration: 300 },
    exitTransition: { type: 'fade', duration: 0 },
    then: {
      type: 'Column',
      props: { width: '100%', maxWidth: '680px', gap: 'region', px: 'gutter' },
      $localState: {
        // The first card offered is chosen to begin with: this device where it can be used.
        aiSetup: { type: 'string', initial: { $: 'first(weApp.ai.aiSetupOptions)' } },
      },
      children: [
        aiSetupHeading('step'),
        {
          type: 'we-scroll-area',
          props: { maxHeight: '52vh' },
          children: [
            {
              type: 'Column',
              props: { gap: 'region', pr: '200', pb: '600' },
              children: [
                ...aiSetupFlow('false', false),
                {
                  type: '$if',
                  props: { condition: { $: "local.aiSetup == 'server'" }, then: aiModelsSection },
                },
              ],
            },
          ],
        },
        // The step's own error slot, as every page with an AI section has: an install refused, or
        // this device that could not be read, says so here rather than nowhere.
        modelAdminError,
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', ax: 'end', wrap: true },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'weApp.ai.localAi.installing' },
                then: {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-muted', flex: '1 1 200px' },
                  children: ['The install continues in the background.'],
                },
              },
            },
            // One way to skip. The choice has no Skip card here (`aiSetupFlow` with no heading), so
            // this is the only one.
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center' },
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'ghost', onClick: { $invoke: 'weApp.ai.skipAiSetup' } },
                  children: ['Skip for now'],
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'solid',
                    // Something to continue with: a model, or local AI on its way.
                    disabled: {
                      $: '!(count(weApp.ai.aiModels) || weApp.ai.localAi.installing || weApp.ai.localAi.installed)',
                    },
                    onClick: { $invoke: 'weApp.ai.finishAiSetup' },
                  },
                  children: ['Continue'],
                },
              ],
            },
          ],
        },
        ...aiForms,
      ],
    },
  },
};

/**
 * A switch in progress, whichever screen it was started from.
 *
 * Switching runs entirely before the reload — kill the executor, respawn it against the other
 * directory, wait for it to be ready — several seconds during which the screen would otherwise look
 * unresponsive.
 *
 * Hoisted per rule 1, and for a second reason: a switch is not a boot state. It can begin from
 * sign-in or from setup and should look identical either way. `startingState` reads the active
 * account, which moved to the target on the click, so the badge is the one being switched *to*.
 */
const switchingState: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep == 'switching'" },
    then: startingState('weApp.session.activeAccount'),
  },
};

/**
 * The one boot outcome with nothing behind it.
 *
 * Every other state is a form or a wait; `error` had neither, so a backend that could not be
 * reached — a web session whose connection failed, an executor that did not come up — left the
 * background painted and nothing on it, with no way forward but closing the app. The message is
 * shown verbatim rather than translated: it comes from the layer that actually failed, and a
 * friendlier sentence in front of it would only describe the guess.
 */
const bootFailure: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep == 'failed'" },
    then: {
      type: 'Column',
      props: { gap: 'group', ax: 'center', maxWidth: '420px' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'warning', color: 'danger-text' } },
            {
              type: 'we-text',
              props: { variant: 'heading-sm', fontWeight: 'regular' },
              children: ["Can't reach your data"],
            },
          ],
        },
        {
          type: 'we-text',
          props: { color: 'text-muted', textAlign: 'center' },
          children: [{ $: '`${appearance.brand.name} couldn’t connect to the storage for your account.`' }],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.session.bootError' },
            then: {
              type: 'we-code',
              props: { block: true },
              children: [{ $: 'weApp.session.bootError' }],
            },
          },
        },
        // "Try again" retries the same remembered connection. "Start again" forgets it, so a person
        // whose connection keeps failing is never stuck.
        {
          type: 'Row',
          props: { gap: 'peers', ax: 'center', wrap: true },
          children: [
            {
              type: 'we-button',
              props: { text: 'Try again', variant: 'solid', onClick: { $invoke: 'weApp.session.retryBoot' } },
            },
            {
              type: 'we-button',
              props: { text: 'Start again', variant: 'outline', onClick: { $invoke: 'weApp.session.changeHost' } },
            },
          ],
        },
      ],
    },
  },
};

/**
 * The one wait with a way out. The connection is up to the person in a window of its own (the
 * identity site's, on the web), which may sit behind this one or have been opened with no click; a
 * spinner alone left them with nothing to do. The step's title names the window, and "Start again"
 * forgets the remembered connection, so the next load asks where to sign in. An ordinary start
 * (`starting`) says none of this.
 */
const waitingOnPerson: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep == 'waitingOnPerson'" },
    then: {
      type: 'Column',
      props: { gap: 'group', ax: 'center', maxWidth: '420px' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
            {
              type: 'we-text',
              props: { variant: 'heading-sm', fontWeight: 'regular' },
              children: [{ $: 'session.signIn.title' }],
            },
          ],
        },
        {
          type: 'we-text',
          props: { color: 'text-muted', textAlign: 'center' },
          children: [{ $: 'session.signIn.message' }],
        },
        {
          type: 'Row',
          props: { gap: 'peers', ax: 'center', wrap: true },
          children: [
            {
              type: 'we-button',
              props: { text: 'Start again', variant: 'outline', onClick: { $invoke: 'weApp.session.changeHost' } },
            },
          ],
        },
      ],
    },
  },
};

/**
 * The centre of the sign-in screen: whoever is signing in and the step they are on — switching,
 * setting up, choosing AI, starting, preparing, unlocking, creating, or why it failed. Published as
 * `host.signIn.form`, so an app's sign-in screen places this rather than redrawing it, and every step
 * and every fix to one arrives in WE's screen and the app's alike.
 *
 * Reads two names its placement binds — `unlockLabel` and `passwordLabel`, the part's inputs, whose
 * defaults are WE's words — so a screen can change what the button says, or label the field, without
 * opening the part. Anything more is opening it a level, in the editor or by hand.
 */
export const signInForm: SchemaNode = {
  type: 'Column',
  // The gap only bites on a first run, where the welcome and the form are both present:
  // every other state renders one branch, and a `$if` rendering nothing is not a flex item.
  props: { width: '100%', ax: 'center', ay: 'start', gap: '800' },
  children: [
    switchingState,
    settingUpState,
    aiSetupStep,
    // Hoisted per rule 1: it must survive `initialising` becoming `createAgent`, so the
    // form materialises underneath it rather than replacing it with a second copy.
    {
      type: '$if',
      props: {
        condition: {
          $: "weApp.session.isFirstRun && session.signInStep == 'create'",
        },
        // Matched to the form's own fade below, so the heading and the fields it belongs to
        // arrive as one thing rather than in sequence.
        enterTransition: { type: 'fade', duration: 300 },
        // Arriving fades; leaving does not. An omitted exit mirrors the enter, which keeps
        // this mounted for 300ms after the state that justified it has gone — and the states
        // that replace it (`switchingState`, `settingUpState`) carry no transition, so they
        // paint immediately, above this one, while it fades. See the form below.
        exitTransition: { type: 'fade', duration: 0 },
        then: welcomeHeading,
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "session.signInStep == 'starting'" },
        then: startingState('weApp.session.activeAccount'),
      },
    },
    // Sign-in: unlock, switch, or create. Modes of one screen rather than separate boot
    // states, because they answer one question and only unlocking touches the session.
    {
      type: '$if',
      props: {
        condition: { $: "session.signInStep in ['unlock', 'preparing']" },
        then: {
          type: 'Column',
          props: { gap: 'group', ax: 'center' },
          // No local state at all: the password is the host field's, and signing in is a
          // lock to try rather than a form to check.
          children: [
            {
              type: '$if',
              props: {
                condition: { $: "session.signInStep == 'preparing'" },
                then: creatingAccountState,
                else: unlockForm,
              },
            },
          ],
        },
      },
    },
    // Setup — this account has no identity yet. Reached on a first run and on the first
    // boot into a created account, and identical either way: name, then password. The name
    // commits by renaming the account, which is why it chains through accountStore.
    {
      type: '$if',
      props: {
        condition: {
          $: "session.signInStep == 'create'",
        },
        enterTransition: { type: 'fade', duration: 300 },
        /*
          Leaving is instant, arriving fades.

          Both ways out of this form hand over to a node that paints immediately —
          `switchingState` when another account is clicked, `settingUpState` when this one
          is submitted. An omitted `exitTransition` mirrors the enter, so the form stayed
          mounted and fading for 300ms after either, and both are siblings *above* it in
          this column: the account you just clicked appeared over the form you had just
          left, for long enough to read as a glitch rather than a transition.

          Fading out only works against something that is also fading in. Where the
          replacement is instant, so is the departure.
        */
        exitTransition: { type: 'fade', duration: 0 },
        then: {
          type: 'Column',
          props: { gap: '700', ax: 'center', width: '100%', maxWidth: '300px' },
          $localState: {
            name: {
              type: 'string',
              // Blank, not seeded from the account: this is the name people will see, so
              // offering "Main" or "New account" as a starting point invites accepting a
              // placeholder as an identity.
              initial: '',
              validate: [{ rule: 'required', message: 'Enter a name' }],
            },
            // No password here: it is typed into the host's own field below, which checks
            // the confirmation itself — "required", "the same twice" and the minimum length,
            // written once in `credential.ts` (`MIN_PASSWORD_LENGTH`), not here.
            // Composition rules stay out: a length is the only one.
          },
          children: [
            {
              type: 'Column',
              props: { gap: '700', ax: 'center', width: '100%' },
              children: [
                // Absent on a first run: the welcome hoisted above the boot-state branches
                // is already the heading for this form, and it says the same thing without
                // being torn down and rebuilt when the state changes underneath it. What is
                // left here is the case it is actually for — adding an account to a machine
                // that already has one, where "New account" answers a real question rather
                // than "new compared to what?"; it reads "Create your account", the button "Create".
                {
                  type: '$if',
                  props: {
                    condition: { $: '!weApp.session.isFirstRun' },
                    then: {
                      type: 'Row',
                      props: { gap: 'peers', ay: 'center' },
                      children: [
                        { type: 'we-icon', props: { name: 'user-plus', color: 'accent-text' } },
                        {
                          type: 'we-text',
                          props: { variant: 'heading-md', fontWeight: 'regular' },
                          children: ['Create your account'],
                        },
                      ],
                    },
                  },
                },
                // Form
                {
                  type: 'Column',
                  props: { gap: 'group', width: '100%' },
                  children: [
                    // Picture — optional, and held until an agent exists to upload to.
                    {
                      type: 'EditableImage',
                      props: {
                        src: { $: 'weApp.profile.pendingAvatar' },
                        alt: 'Profile picture',
                        aspect: 1,
                        placeholderIcon: 'user',
                        uploadLabel: 'Add image',
                        editLabel: 'Change image',
                        fontSize: '200',
                        width: '120px',
                        height: '120px',
                        r: 'avatar',
                        alignSelf: 'center',
                        // mb: '100',
                        onImageChange: { $invoke: 'weApp.profile.setPendingAvatar', args: [{ $: 'arg' }] },
                      },
                    },
                    // The profile's name, not a separate local label. One DID, one
                    // identity, one thing to type.
                    // The error's line is held, as under the password fields, so the form does not
                    // jump when "Enter a name" arrives.
                    withReservedError(field({ name: 'name', label: 'Name', placeholder: 'Name...', validated: true })),
                    // Password + confirm, in the host's field. It sets `type: 'password'`
                    // and the reveal toggle on both, and keeps what is typed out of
                    // template state — see `CredentialField`.
                    { type: 'CredentialField', props: { purpose: 'new' } },
                  ],
                },
                {
                  type: 'we-button',
                  props: {
                    text: 'Create',
                    mt: '300',
                    // Clickable whatever the fields say: the click is what asks the
                    // question, so it touches every field and the errors arrive together.
                    // Disabled only while the request is in flight.
                    loading: { $: 'weApp.session.createAgentLoading' },
                    // One action rather than a chain: the ordering is load-bearing
                    // (the profile cannot be published until the agent exists) and the
                    // failure handling differs per step. See completeAccountSetup.
                    onClick: [
                      { $touch: '$all' },
                      // The password field's errors, which `$touch` cannot reach.
                      { $invoke: 'weApp.session.touchCredential' },
                      {
                        $if: {
                          condition: { $: 'formValid() && weApp.session.credentialConfirmed' },
                          then: {
                            $invoke: 'weApp.profile.completeAccountSetup',
                            args: [{ $: 'local.name' }],
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      },
    },
    waitingOnPerson,
    bootFailure,
    // Finishing state — non-interactive. The agent exists and the session is loaded; the name
    // and picture collected on the setup screen are being published. Everything was asked for
    // already, so this is a progress indicator rather than a step.
  ],
};

/**
 * The other accounts on this device, and a way to add one — on the steps where somebody might want a
 * different account, and faded out as they leave. Published as `host.signIn.accounts`.
 *
 * Carries no position, and must not: a transitioning `$if` renders its content inside a wrapper div
 * that copies `position` from the content but not the offsets that go with it, so anchoring in here
 * put the list a screen-height below the window. The screen placing it anchors a box around it,
 * out of flow, and the fade only ever lays out inside a box that is already where it should be.
 * Create is offered on signing in only — beside a setup form it would offer to start over on the
 * thing being started.
 */
export const signInAccounts: SchemaNode = {
  type: '$if',
  props: {
    // One node across all three states rather than one per state, so that moving
    // between them is not an unmount and a remount of the same list — and so the
    // exit below describes the list leaving rather than a boot state changing.
    //
    // Including `initialising` is the whole point of rendering this at the root.
    // Gated on `login` alone it was absent for the first phase of every boot — so
    // on a switch it vanished and returned even though its data was there the whole
    // time, which read as the data being late rather than the node being unmounted.
    //
    // Not while `settingUp`, which begins the moment the setup form is submitted
    // rather than one boot state later: gating on the boot state alone kept the list
    // up through the first half of "Setting up your account..." and dropped it
    // mid-message — two disappearances for one act. It is also a live escape hatch,
    // and switching accounts restarts the app: leaving it clickable while the agent
    // is being created and the profile published is offering to abandon a half-made
    // identity.
    condition: {
      $: "session.signInStep in ['switching', 'starting', 'preparing', 'unlock', 'create', 'failed'] && weApp.session.canManageAccounts && weApp.session.activeAccount && !weApp.session.isFirstRun",
    },
    // Faded out rather than cut, because this leaves at the same moment the form it
    // sits beside does, and the form is replaced by a spinner rather than removed —
    // one thing dissolving beside another arriving reads as a single change. No
    // enter transition: on a switch it is meant to already be there, and fading it
    // in would reintroduce the "data arriving late" impression the gate avoids.
    exitTransition: { type: 'fade', duration: 300 },
    then: accountSwitcher(),
  },
};

export const bootScreen: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep != 'ready'" },
    exitTransition: { type: 'fade', duration: 500, easing: 'ease-out' },
    then: {
      type: 'Column',
      props: {
        width: '100%',
        height: '100%',
        ax: 'center',
        ay: 'center',
        gap: 'group',
        // The surface the theme paints, its own image included; WE's fields are a layer above it.
        bg: 'surface-sunken',
        position: 'absolute',
        zIndex: 9999,
      },
      children: [
        /*
          WE's fields, as decoration of this screen's own rather than its background.

          They were the frame's `bgImage`, which takes the place of whatever the theme lays on the
          surface — so a theme with an image of its own lost it on this one screen. A layer of their
          own leaves the surface the theme's, as on every other screen, and an app's sign-in, whose
          frame is its own, simply has none. Under everything (`zIndex: -1` inside the frame's
          stacking context), so nothing above it is washed or blocked. Swap `blobBackground` for
          `hueSweepBackground` for the concentric version.
        */
        {
          type: 'Column',
          props: {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            zIndex: -1,
            bgImage: blobBackground,
            // Not `opacity`, which a layer could take — but faded the way it always was: the image
            // washed toward the surface under it, so it draws exactly as it did.
            bgImageOpacity: 0.3,
            bgImageTint: 'surface-sunken',
          },
        },
        // Cornered rather than centred, so the middle of the screen is whoever is signing in.
        logoCorner,
        // WE's own sign-in is built from the parts an app's places, so the two cannot drift.
        { type: '$part', props: { id: 'host.signIn.form' } },
        // Anchored to the window, out of flow — see `signInAccounts` for why outside it.
        {
          type: 'Column',
          props: { position: 'absolute', bottom: '300', left: '300', zIndex: 1 },
          children: [{ type: '$part', props: { id: 'host.signIn.accounts' } }],
        },
      ],
    },
  },
};
