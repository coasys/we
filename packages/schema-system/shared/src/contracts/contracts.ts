import { READ_STATUS_SHAPE } from './readStatus';
import type { HostContract } from './types';

/** A space's task states, as `vocabulary` lists them. */
const TASK_STATE_ROWS =
  "{ id: string, slug: string, name: string, semantic: 'open' | 'active' | 'blocked' | 'done' | 'cancelled', icon: string, color: string, retired: boolean, approvals: number, approverKind: string, evidence: { entity: string, where?: Record<string, string | number | boolean>, via: string, min: number }[] }[]";

/** A space's kinds of involvement, as `vocabulary` lists them. */
const INVOLVEMENT_KIND_ROWS =
  "{ id: string, slug: string, name: string, semantic: 'responsible' | 'reviewing' | 'committed' | 'interested' | 'declined', reflexive: boolean, appliesTo: string[], icon: string, color: string, retired: boolean }[]";

/** A move asked for and not made yet, as a run lists it. */
const PROPOSAL =
  '{ to: string, approvers: string[], rejecters?: string[], abstainers?: string[], askedAt?: number, note?: string }';

/** One record going through a workflow, as the backend reports it. */
const RUN = `{ record: string, state: string | null, since?: number, lastActivity?: number, waiting: ${PROPOSAL}[], stalled: boolean }`;

/** A move asked for, as a record's own view of it reads: where to, who agreed, who is against, how many it needs. */
const ASK =
  '{ to: string, toLabel: string, approvers: string[], rejecters: string[], needs: number, note: string, mine: boolean }';

/** A step of a workflow, as its detail draws it. */
const STEP =
  '{ name: string, label: string, final: boolean, approvals: number, approverKind: string, approverLabel: string, evidence: { entity: string, via: string, min: number, max: number | null, label: string }[], requires: string[], hint: string, alsoFrom: string[] }';

/**
 * The host contracts: the host state and actions a template may rely on beyond records,
 * `$query` and declared operations, as named, versioned member lists.
 *
 * ## What is in a contract, and what is not
 *
 * A member is here when a second host could reasonably provide it and built-in templates use it: the
 * address, what is on screen, who is around, who people are, and the settings of the space a
 * template is drawn in. Three kinds of member are left out on purpose:
 *
 * - **Data reads and writes with a neutral equivalent.** A post is written by `ops.core.createPost`,
 *   and a space's records are read by `$query`. A contract that carried them would make every host
 *   restate the data layer. A read over records is added only where the
 *   host adds meaning every reader would otherwise repeat: the space's task states in the community's
 *   order, normalised, with the ones still offered (`vocabulary`), and the kinds of record a space has
 *   with how each is drawn and made (`entities`). A workflow's runs come from the backend's workflow
 *   port rather than from records, so `workflows` carries them.
 * - **View models that are template work.** A sidebar's ordered rows or a picker's option list are
 *   arrangement, which a template expresses over the contract's plain state.
 * - **WE's own chrome.** Accounts, the runtime, the library, the editor, the panels' arrangement:
 *   members a host's own surfaces need and a portable template has no business naming. An app's
 *   chrome needs a small vocabulary of its own — open a view, the space's settings, the dialogs for a
 *   new space, the module launchers — which is `shell`, provided only by a host that draws app chrome.
 *
 * Everything else a template reaches in WE is under one of WE's own app contracts (`weApp.<area>`,
 * `weApp.ts`): named by id like these, and listing one says the template needs WE.
 *
 * ## Groups stay the grant
 *
 * A contract says what a host provides; the capability group on each member still decides whether a
 * template may have it. A contract can hold members of several groups (navigation reads the address,
 * which is `view-state`), and the bag is built from groups exactly as before.
 *
 * ## Names
 *
 * A member is written under its contract's namespace — `navigation.params`, `viewState.openPanel`,
 * `spaceSettings.currentSpace` — never under the store a host keeps it in. Stores are how one host is built
 * and may be split or merged; the contract is what a template relies on. So the first segment of a name says
 * whether it travels: a contract namespace does, a store name (`spaceStore.firstScreenOpen`) is WE's alone.
 *
 * Every member here must be classified in the host's template surface with the same group, kind and
 * `ambient` — the app shell's tests hold the two together.
 */
export const HOST_CONTRACTS: readonly HostContract[] = [
  {
    id: 'navigation',
    namespace: 'navigation',
    version: '0.5.0',
    title: 'Navigation',
    description:
      'The address, and moving around it: where the person is, the query on the page, the sections of the space on screen, and going somewhere else. Which spaces the person holds is not here: a space template sees only the space it is in, and the list is `shell.spaces`, granted apart.',
    members: [
      {
        path: 'navigation.currentPath',
        kind: 'state',
        group: 'view-state',
        shape: 'string',
        description: 'The path on screen, without its query.',
        events: ['address'],
      },
      {
        path: 'navigation.segments',
        kind: 'state',
        group: 'view-state',
        shape: 'string[]',
        description: 'The path split at each "/", empty segments left out.',
        events: ['address'],
      },
      {
        path: 'navigation.templateSegments',
        kind: 'state',
        group: 'view-state',
        shape: 'string[]',
        description:
          'The segments below the prefix the host mounts the template under: the template’s own coordinate space, the same wherever the host puts it.',
        events: ['address'],
      },
      {
        path: 'navigation.params',
        kind: 'state',
        group: 'view-state',
        shape: 'Record<string, string>',
        description:
          'The address’s query parameters, by name, as text. A record’s id is one of these, never a segment.',
        events: ['address'],
      },
      {
        path: 'navigation.navigate',
        kind: 'action',
        group: 'navigation',
        args: [
          { name: 'to', type: 'string' },
          { name: 'options', type: '{ query?: Record<string, string> }', optional: true },
        ],
        description:
          'Goes to a path, resolved against the route the calling node is in: "." is that route, ".." the one above, "./x" a page below, "~/x" from the template’s root, "?q" the page on screen with that query, and an absolute path leaves the template — and may leave the space, putting another one, or none, on screen.',
        ambient: true,
        events: ['address', 'space'],
      },
      {
        path: 'navigation.setParam',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'value', type: 'string | null' },
          { name: 'options', type: '{ push?: boolean }', optional: true },
        ],
        description:
          'Writes one query parameter, or removes it with null. Replaces the history entry unless `push` asks for a new one.',
        ambient: true,
        events: ['address'],
      },
      {
        path: 'navigation.back',
        kind: 'action',
        group: 'navigation',
        args: [],
        description: 'Goes back one history entry. Does nothing at the start of the session’s history.',
        ambient: true,
        events: ['address'],
      },
      {
        path: 'navigation.spacePath',
        kind: 'state',
        group: 'navigation',
        shape: 'string',
        description:
          'The path the space on screen’s own pages hang off, empty outside a space. For a link that must reach the space from a surface whose "~/" is its own root.',
        events: ['space'],
      },
      {
        path: 'navigation.viewNav',
        kind: 'state',
        group: 'navigation',
        shape: '{ id: string, segment: string, label: string, icon: string, path: string }[]',
        description:
          'The sections of the space on screen, as a navigation strip reads them: those the community enabled, less those this person hid, in order. The same list the host builds the section routes from.',
        events: ['space'],
      },
      {
        path: 'navigation.navigateToSpace',
        kind: 'action',
        group: 'navigation',
        args: [
          { name: 'spaceId', type: 'string' },
          { name: 'view', type: 'string', optional: true },
        ],
        description:
          'Goes to a space the person holds, by its dataset id or its shared id, and optionally to one of its sections.',
        ambient: true,
        events: ['address', 'space'],
      },
      {
        path: 'navigation.openRecordRef',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'ref', type: 'string' }],
        description:
          'Goes to whatever a record reference names: the space, and the record’s own page in it. A reference naming only a dataset opens the space; one naming a person does nothing.',
        ambient: true,
        events: ['address', 'space'],
      },
      {
        path: 'navigation.joinSpace',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'link', type: 'string' }],
        description:
          'Asks to join the space a link names — a share link, the backend’s own address for it, or the id from either. The host always asks the person first, in a prompt of its own that names the space as the link resolves it and says that joining shares who they are with its members. Nothing changes until they agree; a refusal changes nothing, causes no event and answers as a refused action does. Agreed, the space is joined, or found among those held, and gone to as `navigateToSpace` goes to a space — unless the address already names it, which is kept with its page and query. Going to one of its pages is `navigateToSpace` with a view, which a template chains on the join’s success.',
        events: ['address', 'space'],
      },
    ],
    events: [
      {
        name: 'address',
        changes: ['navigation.currentPath', 'navigation.segments', 'navigation.templateSegments', 'navigation.params'],
        description: 'The address changed: a navigation, a query parameter written, or a step through history.',
      },
      {
        name: 'space',
        changes: ['navigation.spacePath', 'navigation.viewNav'],
        description: 'A different space is on screen, or the sections of this one changed.',
      },
    ],
  },
  {
    id: 'view-state',
    namespace: 'viewState',
    version: '0.4.0',
    title: 'View state',
    description:
      'What the person is looking at that is not the address and is never stored in a space: the panels a template declared, which of them are open and with what, scrolling to something, and named clocks. Every host that draws a template has these, a phone and a page rendered once included.',
    members: [
      {
        path: 'viewState.panelInstances',
        kind: 'state',
        group: 'view-state',
        shape: '{ id: string, panel: string, inputs: object, title?: string }[]',
        description:
          'The panel instances open on screen: which declared panel each is of, and what it was opened with.',
        events: ['panels'],
      },
      {
        path: 'viewState.openTemplatePanel',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'panelId', type: 'string' }],
        description:
          'Puts back a declared panel that was closed. Not an instance of its own, so `panelInstances` does not change; where the host provides layout, the arrangement does (its `layout` event).',
        ambient: true,
        events: [],
      },
      {
        path: 'viewState.closeTemplatePanel',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'panelId', type: 'string' }],
        description:
          'Closes a panel the template declared, by its id. Not an instance, so `panelInstances` does not change; where the host provides layout, the arrangement does (its `layout` event).',
        ambient: true,
        events: [],
      },
      {
        path: 'viewState.openPanel',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'panelId', type: 'string' },
          { name: 'inputs', type: 'object', optional: true },
          { name: 'options', type: '{ key?: string, title?: string }', optional: true },
        ],
        description:
          'Opens another instance of a declared panel with these inputs, or brings forward the one already open with the same inputs (or `key`).',
        ambient: true,
        events: ['panels'],
      },
      {
        path: 'viewState.dragPanel',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'panelId', type: 'string' },
          { name: 'inputs', type: 'object', optional: true },
          { name: 'pointer', type: '{ x: number, y: number, pointerId?: number }' },
          { name: 'options', type: '{ key?: string, title?: string }', optional: true },
        ],
        description:
          'Takes an instance out by the pointer that is dragging it. Nothing opens while the pointer is held: the snap guides and an outline show where it would go, and the instance is opened as `openPanel` does at the snap point or lane edge under the pointer when it is released there. Released over none, or cancelled, nothing opens. An instance already open with these inputs is moved, not opened again. Only while a press is held. Answers when the pointer is let go: the instance id, or an empty string where nothing opened.',
        ambient: true,
        events: ['panels'],
      },
      {
        path: 'viewState.revealPanel',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'panelId', type: 'string' },
          { name: 'inputs', type: 'object', optional: true },
          { name: 'options', type: '{ key?: string }', optional: true },
        ],
        description:
          'Brings forward the instance `openPanel` opened with these inputs, and answers its id; answers an empty string, and does nothing, where none is open.',
        ambient: true,
        events: [],
      },
      {
        path: 'viewState.closePanel',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'instanceId', type: 'string' }],
        description: 'Closes an instance `openPanel` opened.',
        ambient: true,
        events: ['panels'],
      },
      {
        path: 'viewState.scrollToId',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'id', type: 'string' }],
        description: 'Scrolls the element with that id into view.',
        ambient: true,
        events: [],
      },
      {
        path: 'viewState.clocks',
        kind: 'state',
        group: 'view-state',
        shape:
          'Record<string, { at: number | null, atIso: string, atLabel: string, from: number | null, to: number | null, progress: number, playing: boolean, speed: number, loop: boolean, canPlay: boolean, viewFrom: number | null, viewFromIso: string, viewTo: number | null, viewToIso: string }>',
        description:
          'Named clocks: a moment being looked at and the playback that moves it. Everything naming a clock follows the same one. `at` is milliseconds since 1970, or null for "show everything". `viewFrom`/`viewTo` are the range in view — what a timeline is scrolled to, and what layers following the view draw — or null when nothing has narrowed it.',
        events: ['clock'],
      },
      {
        path: 'viewState.play',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'name', type: 'string' }],
        description: 'Plays the clock from where it is, or from the start; does nothing with no range to cross.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.pause',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'name', type: 'string' }],
        description: 'Stops the clock where it is.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.toggle',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'name', type: 'string' }],
        description: 'Plays or pauses the clock.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.seek',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'at', type: 'number | string | null' },
        ],
        description: 'Shows that moment, in milliseconds or as an ISO date; null shows everything again.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.seekProgress',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'fraction', type: 'number' },
        ],
        description: 'Shows the moment that far through the clock’s range, from 0 to 1.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.setSpeed',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'speed', type: 'number' },
        ],
        description: 'Plays faster or slower; 2 is twice as fast, and 1 the default.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.setLoop',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'loop', type: 'boolean' },
        ],
        description: 'Starts again at the end rather than stopping.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.configure',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          {
            name: 'settings',
            type: '{ from?: number | string, to?: number | string, speed?: number, duration?: number | string, rate?: number, loop?: boolean, viewFrom?: number | string | null, viewTo?: number | string | null }',
          },
        ],
        description:
          'Sets several things at once: a fixed range, how long the whole range takes to play, a fixed pace (`rate` 1 is real time), or the range in view.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.setView',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'from', type: 'number | string | null' },
          { name: 'to', type: 'number | string | null' },
        ],
        description:
          'Shows that range — milliseconds or ISO dates, either order — on everything following the clock; null for either clears it, and followers show everything again. Not kept inside the playing range, and the moment does not move.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.zoomView',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'factor', type: 'number' },
          { name: 'around', type: 'number | string | null', optional: true },
        ],
        description:
          'Zooms the range in view: 2 shows twice as long, 0.5 half as long, keeping `around` in place (by default the moment, else the middle). With no view yet it zooms the playing range; never narrower than a second.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.panView',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'name', type: 'string' },
          { name: 'by', type: 'number | string' },
        ],
        description:
          'Moves the range in view later by milliseconds or a span (`"7d"`), earlier when negative (`"-7d"`). Does nothing with no view.',
        ambient: true,
        events: ['clock'],
      },
      {
        path: 'viewState.reactionOrders',
        kind: 'state',
        group: 'view-state',
        shape: 'Record<string, string[]>',
        description:
          'By record id, the order its reaction types were settled into on a press, as type ids: what a template passes to `signalTypesByUse` as `order`, so the row the person pressed does not move under them. Emptied whenever the address changes or another space is on screen, so a record looked at again is drawn by use.',
        events: ['reactionOrders'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'viewState.holdReactionOrder',
        kind: 'action',
        group: 'view-state',
        ambient: true,
        args: [
          { name: 'record', type: 'string' },
          { name: 'ids', type: 'string[]' },
        ],
        description:
          'Holds the order a record’s reaction types are drawn in now, as type ids, until the address changes. Called by a reaction’s own press, before the reaction is written.',
        events: ['reactionOrders'],
      },
    ],
    events: [
      {
        name: 'panels',
        changes: ['viewState.panelInstances'],
        description: 'A panel instance opened or closed.',
      },
      {
        name: 'clock',
        changes: ['viewState.clocks'],
        description:
          'A clock moved, started, stopped or was reconfigured. A playing clock changes on every frame it moves.',
      },
      {
        name: 'reactionOrders',
        changes: ['viewState.reactionOrders'],
        description: 'An order was held, or the address changed or another space came on screen and every order went.',
      },
    ],
  },
  {
    id: 'session',
    namespace: 'session',
    version: '0.2.0',
    title: 'Session',
    description:
      'Signing in, met at the depth a template chooses: the whole of it as the host’s part, the current step described as data for the template to draw in its own style, or the step alone for a template redrawing each state. Never a secret: a password is the host’s own field, placed by the template and read by the host.',
    definedBy: 'host-contracts/session.md',
    members: [
      {
        path: 'session.signInStep',
        kind: 'state',
        group: 'session',
        shape:
          "'switching' | 'setUpAi' | 'settingUp' | 'starting' | 'waitingOnPerson' | 'preparing' | 'unlock' | 'create' | 'failed' | 'ready'",
        description:
          'Which state signing in is in. `ready` is signed in; `unlock` and `create` ask the person something; `failed` could not start; `waitingOnPerson` waits on the person in another window and offers Start again; the rest are waits.',
        definedBy: 'host-contracts/session.md#the-requirement',
        events: ['signIn'],
      },
      {
        path: 'session.signIn',
        kind: 'state',
        group: 'session',
        shape:
          "{ step: string; title: string; message: string; fields: { id: string; name: string; label: string; control: 'text' | 'credential' | 'image'; required: boolean; rules: object[]; options: object[]; placeholder: string; accept: string; initial: string; purpose: '' | 'current' | 'new' }[]; actions: { id: string; label: string; primary: boolean }[]; error: string; busy: boolean; part: string }",
        description:
          'The current step, described: what it asks for as a record form’s rows (a `credential` row is the host’s password field, placed with its `purpose`), what can be done, why the last attempt failed, whether an answer is being acted on, and a host part to place for what cannot be described.',
        definedBy: 'host-contracts/session.md#the-described-step',
        events: ['signIn'],
      },
      {
        path: 'session.submitSignIn',
        kind: 'action',
        group: 'session',
        args: [
          { name: 'action', type: 'string' },
          { name: 'values', type: 'Record<string, unknown>', optional: true },
        ],
        description:
          'Answers the current step with one of its actions and its fields’ values by name, never a password. Ends done, or refused with `no-step` when the step has moved on, `invalid` for a value it refuses, or `failed`.',
        definedBy: 'host-contracts/session.md#answering-a-step',
        events: ['signIn'],
      },
    ],
    events: [
      {
        name: 'signIn',
        changes: ['session.signInStep', 'session.signIn'],
        description:
          'Signing in moved to another step, or the step it is on changed: an answer is being acted on, or why the last one failed.',
      },
    ],
    elements: [
      {
        type: 'CredentialField',
        props: [
          { name: 'purpose', description: '`current` to prove who the person is, `new` to set a credential.' },
          {
            name: 'onSubmit',
            description: 'Fired when the person finishes typing (Enter), with nothing: the value stays with the host.',
          },
        ],
        description:
          'The host’s credential field, placed for a `credential` row. What is typed reaches the host and never the template; `session.submitSignIn` reads it from here.',
        definedBy: 'host-contracts/session.md#the-described-step',
      },
    ],
  },
  {
    id: 'layout',
    namespace: 'layout',
    version: '0.2.0',
    title: 'Layout',
    description:
      'How the panels a template declared are arranged on a screen that docks them in lanes: which lanes are folded away, whether the person has moved anything from where the template put it, and putting it all back. A host that draws panels one at a time, or not at all, leaves this contract out and still provides view-state.',
    members: [
      {
        path: 'layout.layoutDirty',
        kind: 'state',
        group: 'view-state',
        shape: 'boolean',
        description:
          'One of the template’s declared panels has been moved, resized or closed, or a lane folded — what a "reset layout" control is gated on. False for a template declaring no panels.',
        events: ['layout'],
      },
      {
        path: 'layout.collapsedLanes',
        kind: 'state',
        group: 'view-state',
        shape: 'string[]',
        description: 'The lanes of the template on screen the person has folded away, by name.',
        events: ['layout'],
      },
      {
        path: 'layout.toggleLane',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'lane', type: 'string' }],
        description: 'Folds a lane away, or brings it back. Its contents stay mounted while folded.',
        ambient: true,
        events: ['layout'],
      },
      {
        path: 'layout.setLaneCollapsed',
        kind: 'action',
        group: 'view-state',
        args: [
          { name: 'lane', type: 'string' },
          { name: 'collapsed', type: 'boolean' },
        ],
        description: 'Folds a lane away or brings it back, as said rather than flipped.',
        ambient: true,
        events: ['layout'],
      },
      {
        path: 'layout.focusInLane',
        kind: 'action',
        group: 'view-state',
        args: [{ name: 'lane', type: 'string' }],
        description:
          'Moves focus into a lane just brought back: its selected row, else its first control. What the way back from a view covering the lane calls after `setLaneCollapsed`, so the keyboard is left on screen. Nothing a contract reads changes.',
        ambient: true,
        events: [],
      },
      {
        path: 'layout.resetTemplateLayout',
        kind: 'action',
        group: 'view-state',
        args: [],
        description:
          'Puts every declared panel back as the template declared it, reopening the closed ones and unfolding every lane.',
        ambient: true,
        events: ['layout'],
      },
    ],
    events: [
      {
        name: 'layout',
        changes: ['layout.layoutDirty', 'layout.collapsedLanes'],
        description:
          'A declared panel moved, resized, closed or was put back, or a lane folded or unfolded. Closing or reopening a declared panel through view-state is one of these too.',
      },
    ],
  },
  {
    id: 'presence',
    namespace: 'presence',
    version: '0.2.0',
    title: 'Presence',
    description:
      'Who else is in the space on screen right now, and what this person says about themselves to them. Nothing here is stored: it is said while the person is present and gone when they are not.',
    members: [
      {
        path: 'presence.available',
        kind: 'state',
        group: 'presence',
        shape: 'boolean',
        description:
          'There is anybody to be present to here. False in a personal space; gate presence on it rather than drawing an empty roster.',
        events: ['roster'],
      },
      {
        path: 'presence.peers',
        kind: 'state',
        group: 'presence',
        shape: 'PresentAgent[]',
        description:
          'Every peer known in the space on screen, offline included, most recently seen first. A PresentAgent is { did, name, avatar, tone, focus, activities, availability }.',
        events: ['roster'],
      },
      {
        path: 'presence.online',
        kind: 'state',
        group: 'presence',
        shape: 'PresentAgent[]',
        description: 'The peers who are not offline: who is here.',
        events: ['roster'],
      },
      {
        path: 'presence.onlineHere',
        kind: 'state',
        group: 'presence',
        shape: 'PresentAgent[]',
        description:
          'The peers on the same page as this person, for a presence strip on a page. It changes when they move and when this person does.',
        events: ['roster'],
      },
      {
        path: 'presence.availability',
        kind: 'state',
        group: 'presence',
        shape: "'available' | 'busy' | 'away' | 'invisible'",
        description:
          'What this person says about their own availability, as it is published to others: available until they say otherwise. What their own presence dot reads.',
        events: ['self'],
      },
      {
        path: 'presence.setAvailability',
        kind: 'action',
        group: 'presence',
        args: [{ name: 'availability', type: "'available' | 'busy' | 'away' | 'invisible'" }],
        description: 'Sets the status said with this person’s presence. Invisible stops saying anything at all.',
        events: ['roster', 'self'],
      },
      {
        path: 'presence.setActivity',
        kind: 'action',
        group: 'presence',
        args: [{ name: 'activity', type: '{ type: string, id?: string, nodeId?: string, [key: string]: unknown }' }],
        description:
          'Says or replaces what this person is doing — in a call, editing or typing into a record, claiming some work — keyed by its type and id.',
        events: ['roster'],
      },
      {
        path: 'presence.clearActivity',
        kind: 'action',
        group: 'presence',
        args: [
          { name: 'type', type: 'string' },
          { name: 'id', type: 'string', optional: true },
        ],
        description: 'Withdraws an activity; with no id, every one of that type.',
        events: ['roster'],
      },
    ],
    events: [
      {
        name: 'roster',
        changes: ['presence.available', 'presence.peers', 'presence.online', 'presence.onlineHere'],
        description:
          'Somebody arrived, left, moved, or changed what they say about themselves — this person included, so their own move to another page, which changes who shares it, is one too.',
      },
      {
        name: 'self',
        changes: ['presence.availability'],
        description: 'This person changed what they say about their own availability.',
      },
    ],
  },
  {
    id: 'identity',
    namespace: 'identity',
    version: '0.5.0',
    title: 'Identity',
    description:
      'Who people are, as their profiles say: the person viewing, the people of the space on screen, and anybody a template has a DID for — and whom the person viewing has muted and what they have read. A person may write from several devices, each signing with a DID of its own; the host answers every one of those DIDs as the person. Profiles only — never keys, devices or accounts.',
    members: [
      {
        path: 'identity.ownProfile',
        kind: 'state',
        loads: true,
        group: 'identity',
        shape:
          '{ did: string, name: string, firstName?: string, lastName?: string, handle?: string, bio?: string, avatar?: string, coverImage?: string, location?: object } | undefined',
        description:
          'The viewing person’s own profile. `name` is assembled for display and never empty; ask firstName, lastName or handle whether they have set one.',
        events: ['profiles'],
      },
      {
        path: 'identity.profiles',
        kind: 'state',
        group: 'identity',
        shape: 'AgentProfileSummary[]',
        description:
          'Every profile the host holds, each { did, name, firstName, lastName, handle, bio, avatar, coverImage, location }. Look one up by DID; `$agent` asks for one the host does not hold yet. A DID that one of a person’s devices writes under is answered with that person’s profile, here and in `$agent`, so a record’s author finds the person whichever device wrote it.',
        events: ['profiles'],
      },
      {
        path: 'identity.memberDids',
        kind: 'state',
        group: 'identity',
        shape: 'string[]',
        description:
          'The DIDs of everybody in the space on screen, the viewing person included: one DID per person, however many of their devices joined.',
        events: ['members'],
      },
      {
        path: 'identity.ownDids',
        kind: 'state',
        group: 'identity',
        shape: 'string[]',
        description:
          'Every DID that is the viewing person — whichever of their devices wrote a record, and the DID they are listed under among members and profiles. "Is this me" is `X in identity.ownDids`: a record’s author, a member, a holder. This device’s DID comes first and the one the person is listed under last, so `last(identity.ownDids)` is the same on every one of their devices. Never empty once somebody is signed in.',
        events: ['self'],
      },
      {
        path: 'identity.mutedDids',
        kind: 'state',
        group: 'content',
        shape: 'string[]',
        description:
          'The DIDs the viewing person has muted, in every space. Theirs alone: a template hides what these people wrote on this person’s screen, and nothing is removed for anybody else. A muted person is listed under every DID the host knows them by, so `author in identity.mutedDids` hides what any of their devices wrote.',
        events: ['muted'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'identity.readMarkers',
        kind: 'state',
        group: 'content',
        shape: '{ nodeId: string, lastReadAt: string }[]',
        description:
          'When the viewing person last read each node of the space on screen, one row per node they have opened there; no other space’s. Theirs alone, like the mute list. No row means never read. A list rather than a map keyed by node id: find the row with find(identity.readMarkers, { nodeId: … }).',
        events: ['read'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'identity.markRead',
        kind: 'action',
        group: 'content',
        ambient: true,
        args: [{ name: 'nodeId', type: 'string' }],
        description:
          'Notes that the viewing person has read a node of the space on screen, now. Their own and nobody else’s, so it may run with nobody asking: opening a thread is reading it.',
        events: ['read'],
      },
      {
        path: 'identity.updateOwnProfile',
        kind: 'action',
        group: 'agent',
        args: [{ name: 'fields', type: '{ firstName?: string, lastName?: string, handle?: string, bio?: string }' }],
        description: 'Changes what the viewing person says about themselves: the fields given, and only those.',
        events: ['profiles'],
      },
      {
        path: 'identity.setOwnProfileImage',
        kind: 'action',
        group: 'agent',
        args: [
          { name: 'field', type: "'avatar' | 'coverImage'" },
          { name: 'image', type: 'File | null' },
        ],
        description:
          'Sets the viewing person’s picture or cover image to an image they chose, or removes it with null. The host stores the image as it stores images.',
        events: ['profiles'],
      },
      {
        path: 'identity.updateOwnLocation',
        kind: 'action',
        group: 'agent',
        args: [
          {
            name: 'update',
            type: '{ latitude?: number, longitude?: number, city?: string, country?: string }',
          },
        ],
        description:
          'Changes where the viewing person says they are. What is not given is kept from where they said before; with no latitude and longitude given or kept, nothing changes.',
        events: ['profiles'],
      },
    ],
    events: [
      {
        name: 'profiles',
        changes: ['identity.ownProfile', 'identity.profiles'],
        description: 'A profile arrived or changed.',
      },
      {
        name: 'members',
        changes: ['identity.memberDids'],
        description: 'Somebody joined or left the space on screen, or a different space is on screen.',
      },
      {
        name: 'self',
        changes: ['identity.ownDids'],
        description: 'Somebody signed in or out, or the viewing person gained or lost a device.',
      },
      {
        name: 'muted',
        changes: ['identity.mutedDids'],
        description: 'The viewing person muted or unmuted somebody.',
      },
      {
        name: 'read',
        changes: ['identity.readMarkers'],
        description:
          'The viewing person opened a node, so its read marker moved forward; or a different space is on screen, with its own markers.',
      },
    ],
  },
  {
    id: 'space-settings',
    namespace: 'spaceSettings',
    version: '0.6.0',
    title: 'Space settings',
    description:
      'The space a template is drawn in, what this person sees of it, and their own settings for it. Pinned to the space on screen — a template cannot reach another space through these. What every member sees is data: the space’s own record (its name, pictures and defaults, read as `currentSpace`) and its rules (`policy`), changed by the space’s operations. What only this person sees is the host’s: the sections and modules they hide and their own module settings.',
    members: [
      {
        path: 'spaceSettings.currentSpace',
        kind: 'state',
        group: 'content',
        shape: 'Space | null',
        description:
          'The Space record of the space on screen (name, description, avatar, coverImage, hue, defaultTemplateId, defaultThemeId, location, root, and its other fields). On arrival in a space the host holds, this reads the record the host already has at once, then the space’s own read when it answers. Null only outside a space, or for a space the host has never read.',
        events: ['space'],
        freshness: { own: 'held', peers: 'live' },
        definedBy: 'records/README.md#records-and-their-metadata',
      },
      {
        path: 'spaceSettings.canAdministerCurrentSpace',
        kind: 'state',
        group: 'navigation',
        shape: 'boolean',
        description:
          'Whether this person administers the space on screen: they hold its `admin` role, or made it while nobody does; a personal space is its owner’s. Where the backend does not enforce the space’s rules it is true for everybody in the space: to show whether they hold the `admin` role, read `spaceSettings.policy.roles`. The same answer the operations only an administrator may run check, under every set of rules — including rules nobody may change, or that give changing them to another role, since whether somebody may change the rules is a separate question (`can` with `Policy.edit`). Gate a settings control on it, not on who wrote a record.',
        events: ['space'],
      },
      {
        path: 'spaceSettings.myModuleSettings',
        kind: 'state',
        group: 'space-settings',
        shape:
          '{ group: string, groupLabel: string, key: string, label: string, description: string, type: string, options: object[], value: unknown, source: string, set: boolean, locked: boolean, lockedBy: string }[]',
        description:
          'The settings this person has for the capabilities of the space on screen, as rows a screen draws: `value` resolved across every level, `source` the level that decided it, `set` whether this person holds one, `locked` whether a level above forces it.',
        events: ['settings'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'spaceSettings.viewSlots',
        kind: 'state',
        group: 'navigation',
        shape:
          '{ id: string, label: string, accepts: { subject: string, entity?: string, kind?: string }, options: { id: string, name: string, icon: string, entity?: string, kind?: string, editable: boolean, fromSpace: boolean }[], recordOptions?: { id: string, name: string, icon: string, entity?: string, kind?: string, editable: boolean, fromSpace: boolean }[], chosen: string }[]',
        description:
          "The view slots (`$viewSlot`) of the space template on screen, each with the views that fit what it shows and the view the community chose for it: what a switcher beside a slot lists and the space’s settings offer. `chosen` is the community’s choice, empty for the template’s own; a reader’s own choice is the address’s (`navigation.params['view-<slot>']`), and the community’s changes through the space’s operation (`ops.core.setSlotView`). An option is `editable` where it can be changed where it is drawn, and `fromSpace` where it is the space’s own. A slot that takes any record also has `recordOptions`: the views that draw one type of record (a work item’s page), each with its `entity`, which a list of views draws under that type’s shape. They are not choices for the slot, so `options` leaves them out.",
        events: ['space'],
      },
      {
        path: 'spaceSettings.prepareSpaceImage',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'field', type: "'avatar' | 'coverImage'" },
          { name: 'image', type: 'File' },
        ],
        description:
          'Makes a picture the person chose into what the space’s record stores for that field — sized for it — and answers with it, for `ops.core.setSpaceImage` to write. Stores nothing itself.',
        events: [],
      },
      {
        path: 'spaceSettings.setViewVisible',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'viewId', type: 'string' },
          { name: 'visible', type: 'boolean' },
        ],
        description:
          'Shows or hides a section for this person only, without changing what the community has. The sections `navigation` lists follow (its `space` event).',
        events: ['space'],
      },
      {
        path: 'spaceSettings.setModuleVisible',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'moduleId', type: 'string' },
          { name: 'visible', type: 'boolean' },
        ],
        description:
          'Shows or hides a module for this person only, without changing what the community runs. Nothing else in a contract reads which modules this person hides, so no event follows.',
        events: [],
      },
      {
        path: 'spaceSettings.setMyModuleSetting',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'group', type: 'string' },
          { name: 'key', type: 'string' },
          { name: 'value', type: 'unknown', optional: true },
        ],
        description: 'Sets this person’s own value of one setting in the space on screen; with no value, clears it.',
        events: ['settings'],
      },
      {
        path: 'spaceSettings.policy',
        kind: 'state',
        group: 'content',
        shape:
          '{ loaded: boolean, preset: string | null, format: number, permissions: object[], frozen: boolean, me: string | null, roles: string[], sentences: string[] }',
        description:
          'The space on screen’s policy, as the host reads it for the viewing person: what `canAt({ record })` — every action on a record, open or closed with why — and `can({ policy, action, record })` decide from. `preset` names the preset it is exactly, or is null for one the community wrote; `permissions` are its rules as the space holds them; `roles` the roles the viewing person holds here; `sentences` each rule in the host’s words. It decides what to offer only; every write is judged again when it is made.',
        events: ['policy'],
        freshness: { own: 'landed', peers: 'live' },
        definedBy: 'policy/README.md',
      },
      {
        path: 'spaceSettings.wirings',
        kind: 'state',
        group: 'space-settings',
        shape:
          "{ bundle: string, slots: { slot: string, kind: 'role' | 'part', hint: string, to?: string, uses: { workflow: string, state: string }[] }[] }[]",
        description:
          'Which of the space on screen’s roles and kinds of involvement fill each installed app’s slots — the names an app’s workflows count people by — one entry per app that declares any, read from the newest version of the app’s `Wiring` record. A role slot is filled by a role’s slug, a part slot by a kind of involvement’s; `to` is absent while a slot is unwired, and a step counting an unwired slot refuses every ask into it as `unwired`. `uses` lists the steps that count the slot. Changed only by whoever may take `Wiring.edit`.',
        events: ['wiring'],
        freshness: { own: 'landed', peers: 'on-visit' },
        definedBy: 'policy/README.md',
      },
    ],
    events: [
      {
        name: 'space',
        changes: ['spaceSettings.currentSpace', 'spaceSettings.canAdministerCurrentSpace', 'spaceSettings.viewSlots'],
        description:
          'The space on screen changed, or a different one is on screen, or what its template’s view slots offer changed.',
      },
      {
        name: 'settings',
        changes: ['spaceSettings.myModuleSettings'],
        description: 'A setting changed at any level this person’s value resolves through.',
      },
      {
        name: 'policy',
        changes: ['spaceSettings.policy'],
        description: 'The space’s policy changed, or a different space is on screen.',
      },
      {
        name: 'wiring',
        changes: ['spaceSettings.wirings'],
        description: 'An app’s slots were wired again in this space, or a different space is on screen.',
      },
    ],
  },
  {
    id: 'appearance',
    namespace: 'appearance',
    version: '0.4.0',
    title: 'Appearance',
    description:
      'Which template and theme this person is looking at, and what they may choose between: the templates and themes on offer here, the ones on screen, switching between them, and this person’s own choice for the space on screen. Choosing is always this person’s own — it changes what they see and nothing anybody else does. A space’s defaults are its record’s, and change through operations.',
    members: [
      {
        path: 'appearance.switcherGroups',
        kind: 'state',
        group: 'appearance',
        shape:
          '{ label: string, items: { id: string, name: string, icon: string, editable: boolean, renders: string[] }[] }[]',
        description:
          'The templates this person may switch to here, grouped as a switcher lists them: the space’s own, this person’s, and those the host brings. A row’s `id` is the host’s key for that choice — what `switchTemplate` takes and `currentSwitcherId` names — and `editable` says whether it can be changed in place rather than copied first. `renders` names the record types the template declares it draws (its `recordViews` and `draws`), usually none.',
        events: ['templates'],
      },
      {
        path: 'appearance.currentSwitcherId',
        kind: 'state',
        group: 'appearance',
        shape: 'string',
        description: 'The id of the switcher row for the template on screen.',
        events: ['template'],
      },
      {
        path: 'appearance.templateOverrideOptions',
        kind: 'state',
        group: 'appearance',
        shape: '{ label: string, value: string }[]',
        description:
          'What this person may choose to see in the space on screen instead of its default template, as a picker lists it: following the space, following their own default, then every template they have. A `value` is what `setSpaceTemplateOverride` takes.',
        events: ['templates'],
      },
      {
        path: 'appearance.builtInThemes',
        kind: 'state',
        group: 'appearance',
        shape: 'Theme[]',
        description: 'The themes the host brings itself. A Theme is { id, name, … }.',
        events: ['themes'],
      },
      {
        path: 'appearance.installedThemes',
        kind: 'state',
        group: 'appearance',
        shape: 'Theme[]',
        description: 'The themes this person keeps for themselves, which follow them into every space.',
        events: ['themes'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'appearance.spaceThemes',
        kind: 'state',
        group: 'appearance',
        shape: 'Theme[]',
        description: 'The themes the space on screen holds; empty outside a space.',
        events: ['themes'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'appearance.themeOverrideOptions',
        kind: 'state',
        group: 'appearance',
        shape: '{ label: string, value: string }[]',
        description:
          'What this person may choose to see in the space on screen instead of its default theme, as `templateOverrideOptions` lists templates. A `value` is what `setSpaceThemeOverride` takes.',
        events: ['themes'],
      },
      {
        path: 'appearance.currentThemeId',
        kind: 'state',
        group: 'view-state',
        shape: 'string',
        description:
          'The id of the theme on screen: this person’s choice for the space on screen where they made one; else the space’s default or a theme the template on screen brings, the space’s first when that template is the space’s own default; else their own default.',
        events: ['theme'],
      },
      {
        path: 'appearance.spaceThemePinned',
        kind: 'state',
        group: 'appearance',
        shape: 'boolean',
        description:
          'This person has chosen a theme for the space on screen other than the one that would show anyway — whether a "use the space’s theme" control has anything to undo.',
        events: ['theme'],
      },
      {
        path: 'appearance.switchTemplate',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'id', type: 'string' }],
        description:
          'Shows the template a switcher row offers, by the row’s id, keeping the section on screen where the template has it — and the theme it brings, where it brings one. For now only: entering the space again shows what its default and this person’s choice say.',
        events: ['template', 'theme'],
      },
      {
        path: 'appearance.setSpaceTemplateOverride',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'value', type: 'string' }],
        description:
          'Chooses what this person sees in the space on screen instead of its default template, by a `templateOverrideOptions` value, and shows it, with the theme it brings where it brings one. Theirs alone: nobody else’s screen changes.',
        events: ['template', 'templates', 'theme'],
      },
      {
        path: 'appearance.applyTheme',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'themeId', type: 'string' }],
        description:
          'Shows a theme where this person is: chosen for the space on screen, or as their own default outside a space.',
        events: ['theme'],
      },
      {
        path: 'appearance.clearSpaceThemePin',
        kind: 'action',
        group: 'appearance',
        args: [],
        description: 'Withdraws this person’s choice of theme for the space on screen, so its default shows again.',
        events: ['theme'],
      },
      {
        path: 'appearance.setSpaceThemeOverride',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'value', type: 'string' }],
        description:
          'Chooses what this person sees in the space on screen instead of its default theme, by a `themeOverrideOptions` value, and shows it.',
        events: ['theme', 'themes'],
      },
      {
        path: 'appearance.brand',
        kind: 'state',
        group: 'appearance',
        shape:
          '{ active: boolean, name: string, mark: string, wordmark: string, about: string, aboutPage: string, words: { how?: string, record?: string, records?: string, recordType?: string, recordTypes?: string } }',
        description:
          "The app in use, as it names and draws itself: `active` while an app brings a brand of its own, its `name` (the host’s own name otherwise), its `mark` and `wordmark` as image addresses (empty for none), a sentence `about` it, and the id of its own About page (empty for none), which `shell.openView('about')` opens. `words` is what the app calls some of the host's own things: `how`, the space panel's How it works area, and `recordType` and `recordTypes`, what it calls a kind of record and their list there (`shape`, `Shapes`). A word it leaves out is absent, so read one with a fallback.",
        events: ['brand'],
      },
      {
        path: 'appearance.themeMode',
        kind: 'state',
        group: 'appearance',
        shape: "'light' | 'dark' | 'system'",
        description:
          'Whether this person sees the light side of themes, the dark one, or whichever their system asks for.',
        events: ['theme'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'appearance.setThemeMode',
        kind: 'action',
        group: 'agent',
        args: [{ name: 'mode', type: "'light' | 'dark' | 'system'" }],
        description: 'Chooses the light side, the dark one, or the system’s, for this person everywhere.',
        events: ['theme'],
      },
    ],
    events: [
      {
        name: 'templates',
        changes: ['appearance.switcherGroups', 'appearance.templateOverrideOptions'],
        description:
          'The templates on offer changed — a different space is on screen, or one was added or removed — or what the space and this person default to did.',
      },
      {
        name: 'template',
        changes: ['appearance.currentSwitcherId'],
        description: 'A different template is on screen.',
      },
      {
        name: 'themes',
        changes: [
          'appearance.builtInThemes',
          'appearance.installedThemes',
          'appearance.spaceThemes',
          'appearance.themeOverrideOptions',
        ],
        description:
          'The themes on offer changed — a different space is on screen, or one was added or removed — or what the space and this person default to did.',
      },
      {
        name: 'theme',
        changes: ['appearance.currentThemeId', 'appearance.spaceThemePinned', 'appearance.themeMode'],
        description: 'A different theme is on screen, or this person’s choice for the space on screen changed.',
      },
      {
        name: 'brand',
        changes: ['appearance.brand'],
        description: 'A different app is in use, or the app in use changed how it names or draws itself.',
      },
    ],
  },
  {
    id: 'vocabulary',
    namespace: 'vocabulary',
    version: '0.2.0',
    title: 'Vocabulary',
    description:
      'The words the space on screen has for its work: the states a task moves through and the kinds of part people have in a record, each in the community’s order and read the same way on every host, with the ones still offered. The `TaskState` and `InvolvementType` records stay the truth: they are changed through operations (`ops.core.*`), and a template may still `$query` them. A host providing this contract MUST order and normalise the rows by the rules its vectors record (`vectors/vocabularyOrder.json` in the reference host): task states by the community’s order (`Space.taskStates`), then by what each counts as (open, active, blocked, done, cancelled), then by slug, then by id; kinds by what each means (responsible, reviewing, committed, interested, declined), then by slug, then by id, leaving out a kind with no slug — slugs and ids compared by code point.',
    definedBy: 'workflows/definition.md',
    members: [
      {
        path: 'vocabulary.taskStates',
        definedBy: 'workflows/definition.md#states',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: TASK_STATE_ROWS,
        description:
          'Every state the space’s tasks can be in, withdrawn ones included, in the order above; empty while its status reads `loading` (`taskStatesStatus`). `slug` is what `TaskBlock.status` holds, and a rename keeps it. A field a record does not hold reads as its default: a name as the slug, an unknown semantic as `open`, approvals as 1, an approver kind as anybody’s (empty). `evidence` is what must be there before a task enters the state, each requirement as stored: an entity, conditions on it, the relation the task holds it through (empty for anywhere) and how many; `requirementLabel` words one.',
        events: ['taskStates'],
        freshness: { own: 'held', peers: 'live' },
      },
      {
        path: 'vocabulary.offeredTaskStates',
        definedBy: 'workflows/definition.md#states',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: TASK_STATE_ROWS,
        description:
          'The states a person should be offered: `taskStates` without the withdrawn ones. Work already in a withdrawn state keeps it.',
        events: ['taskStates'],
        freshness: { own: 'held', peers: 'live' },
      },
      {
        path: 'vocabulary.involvementKinds',
        definedBy: 'host-functions/catalogs.md#involvements',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: INVOLVEMENT_KIND_ROWS,
        description:
          'Every kind of part a person can have in a record here — assigned, reviewing, going — withdrawn ones included, in the order above; empty while its status reads `loading` (`involvementKindsStatus`). `slug` is what `Involvement.kind` holds. A `reflexive` kind is one a person takes for themselves (an answer, such as going), rather than one somebody gives them. `appliesTo` lists the kinds of record it is offered on, empty for every kind; an unknown semantic reads as `responsible`.',
        events: ['involvementKinds'],
        freshness: { own: 'held', peers: 'live' },
      },
      {
        path: 'vocabulary.offeredInvolvementKinds',
        definedBy: 'host-functions/catalogs.md#involvements',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: INVOLVEMENT_KIND_ROWS,
        description: 'The kinds a person should be offered: `involvementKinds` without the withdrawn ones.',
        events: ['involvementKinds'],
        freshness: { own: 'held', peers: 'live' },
      },
      {
        path: 'vocabulary.taskFlow',
        definedBy: 'workflows/definition.md',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: 'string | undefined',
        description:
          'The name of the workflow the host keeps from the space’s task states, where any of them asks for agreement before a task enters it (more than one approval, an approver kind, or something that must be there first); no value where none does, or where the host has no workflows. Moving a task into a state that asks is a move through this workflow, and its runs say which tasks are waiting.',
        events: ['taskStates'],
        freshness: { own: 'landed', peers: 'live' },
      },
    ],
    events: [
      {
        name: 'taskStates',
        changes: ['vocabulary.taskStates', 'vocabulary.offeredTaskStates', 'vocabulary.taskFlow'],
        description:
          'A task state was made, changed, withdrawn or brought back, or the community reordered them; or a different space is on screen.',
      },
      {
        name: 'involvementKinds',
        changes: ['vocabulary.involvementKinds', 'vocabulary.offeredInvolvementKinds'],
        description:
          'A kind of involvement was made, changed, withdrawn or brought back; or a different space is on screen.',
      },
    ],
  },
  {
    id: 'record-types',
    namespace: 'recordTypes',
    version: '0.7.0',
    title: 'Record types',
    description:
      'The kinds of record the space on screen knows of, and how each is drawn, made and named: WE’s own and the modules’, the record types the community defined (which win over a built-in of the same name), and the classes the space already held that nothing here declares. What lets a template draw a record of a type it was not written for — a record type a community defined this morning is drawn at once. Read-only: a community defines a record type in its settings, and records are written through `record.*` and operations. Derived from the declarations by rules its vectors record (`vectors/recordCatalog.json` in the reference host), so two hosts draw a record the same way; labels sort by code point.',
    definedBy: 'records/record-types.md',
    members: [
      {
        path: 'recordTypes.displays',
        definedBy: 'template/record-display.md#a-display',
        kind: 'state',
        loads: true,
        group: 'content',
        shape:
          "Record<string, { entity: string, label: string, plural: string, icon: string, title: string, summary: string, media: string, mediaRelation: string, fields: { name: string, label: string, kind: string, role: 'title' | 'summary' | 'media' | 'detail', options: string[], vocabulary: string, target: string, many: boolean }[] }>",
        description:
          'How a record of each kind is drawn, by entity name: what many of them are called (`plural`, "Action items"), the property naming it (`title`), the one beneath (`summary`), its picture (`media`, or `mediaRelation` for an image it links to), and every field worth showing, in order. A field whose values are a community vocabulary names it (`vocabulary`, such as `taskState`), and its `options` are the community’s own — a task’s `status` offers the space’s state slugs, not the three a record type declares. Index it by a row’s type: `recordTypes.displays[row.__subjectClass]`.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.kinds',
        definedBy: 'template/record-display.md#a-display',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: '{ label: string, value: string, icon: string, hue: string, group: string }[]',
        description:
          'Every kind that can be shown, each with its name, glyph and the palette hue it is drawn in where the community chose no colour: what can be made, then what can only be shown (a drawn connection, the space’s vocabulary, every built-in block).',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.creatable',
        definedBy: 'records/record-types.md#a-record-type',
        kind: 'state',
        loads: true,
        group: 'content',
        shape:
          "{ label: string, value: string, icon: string, hue: string, group: string, description: string, via: 'form' | 'composer' }[]",
        description:
          'What a person can make here, the community’s own record types first, then the built-ins, each group by label. `via` says how one is made: a surface that can only host a form lists the `form` ones.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.declared',
        definedBy: 'records/record-types.md#a-record-type',
        kind: 'state',
        loads: true,
        group: 'content',
        shape:
          "{ name: string, source: 'core' | 'module' | 'space' | 'foreign', plumbing: boolean, properties: string[], nameProperty?: string, interpretationHint?: string, adoption?: 'auto' | 'never', label: string, icon: string, authorable: boolean, blockable: boolean, composed: boolean, authoring: string[] | null, fields: Record<string, { type: string, required?: boolean, default?: string | number | boolean | null, options?: (string | number)[], format?: 'file', control?: string }>, relations: Record<string, { target: string, many: boolean }>, shapeId?: string, targetClass?: string }[]",
        description:
          'Every class the space knows of, each once, from where its name resolves: the community’s record types, the built-ins, the modules’, then the classes the space holds that none of those names (`foreign`), each group by name. `plumbing` marks the host’s own structural classes — the space, its settings, its vocabularies — which a map of what the space has defined leaves out; `nameProperty` is the property naming an instance. Each row also carries what a form for one reads (the `records` catalog’s `recordForm` takes this list): its `label` and `icon`; `authorable`, true for a record type the community defined, every field of which is the author’s; `adoption`, present as `auto` or `never` where the kind says what a pass reading a call does with one it finds (absent means it asks first: `ask`); `blockable` and `composed`, whether it is content and whether it is written in the composer; `authoring`, the fields a person fills in for a built-in kind, in order, or null; and each field and relation as declared. A record type the community defined carries `shapeId`, its own record, which the space’s settings open it by; a class another app wrote carries `targetClass`, the class it is stored as, where the backend says.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.spaceDefined',
        definedBy: 'records/record-types.md#the-document',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: '{ id: string, name: string, icon: string, description: string, version: number, problems: string[] }[]',
        description:
          'The community’s own record types as the space keeps them, one that cannot be adopted included: `problems` says why, and is empty for a healthy one, whose fields and relations are its row of `declared`. `id` is the record type’s own record, what `shell.openRecordTypeEditor` and `shell.deleteRecordType` take; `version` is raised by every accepted edit.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.hintable',
        definedBy: 'records/record-types.md#annotations',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: 'string[]',
        description:
          'The built-in kinds whose declaration says how a pass reading a conversation is to understand them, so a space may tune those words (`shell.openRecordTypeHints`). A community’s own record type may always be tuned, and is not listed.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'recordTypes.interpretable',
        definedBy: 'records/record-types.md#annotations',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: 'string[]',
        description:
          'The kinds a pass reading a conversation may write here: the built-ins that say they can be, the community’s record types that say so, then the classes the space already held, those saying how to be read first. A held class named like one of the others is left out, since the name means the other.',
        events: ['recordTypes'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
    ],
    events: [
      {
        name: 'recordTypes',
        changes: [
          'recordTypes.displays',
          'recordTypes.kinds',
          'recordTypes.creatable',
          'recordTypes.declared',
          'recordTypes.spaceDefined',
          'recordTypes.hintable',
          'recordTypes.interpretable',
        ],
        description:
          'A record type was defined, changed or removed, the space’s key changed how a kind is drawn, or the space’s vocabulary changed (a field drawing from it offers its words); or a different space is on screen.',
      },
    ],
  },
  {
    id: 'workflows',
    namespace: 'workflows',
    version: '0.6.0',
    title: 'Workflows',
    description:
      'The space’s workflows — rules over a record’s state, each a set of steps, the moves allowed between them and what entering a step takes (people agreeing, or something being there) — and the records going through them. Every workflow the space runs is read here, the one the host keeps from the space’s task states (`vocabulary.taskFlow`) included; which one a template shows is the template’s own state, read as `workflows.details[name]`, and laid out as lanes by the `workflowLanes` function. Whoever administers the space writes and removes a workflow (`save`, `remove`); putting one away is the operation `ops.core.setWorkflowArchived`. Asking for a move and agreeing with one are the same call (`move`): there is no separate approval. Voting against a move asked for, or abstaining, is `reject` or `abstain`; a person’s last vote on a move is the one that counts. A final step may call a declared operation when a record enters it (`onComplete`): the operation’s writes land with the move, as whoever’s ask completed it. An operation needing agreement runs as one of these: invoking it opens a run of the one-step workflow it is short for, apart from the record, and others agree through `move` on that run (`canAt()` names it).',
    definedBy: 'workflows/README.md',
    members: [
      {
        path: 'workflows.workflowsAvailable',
        definedBy: 'workflows/README.md#levels',
        kind: 'state',
        group: 'content',
        shape: 'boolean',
        description:
          'The space on screen has workflows at all: its backend offers them and the space is one this host keeps its own records in. False outside a space. Gate a workflow control on it.',
        events: ['workflows'],
      },
      {
        path: 'workflows.capabilities',
        definedBy: 'workflows/README.md#what-an-engine-declares',
        kind: 'state',
        group: 'content',
        shape:
          "{ requirements: ('approvals' | 'evidence' | 'consensus' | 'completion' | 'runs')[], enforcement: 'server' | 'peers', sealedEvidence: boolean, contention: 'stall' | 'first' } | null",
        description:
          'What the backend holding the space can enforce, and how: the kinds of requirement it holds a step to (`consensus`: a step’s agreement may be a rule richer than a count — a ratio, a majority, everyone, no objection, or a combination; `completion`: a final step may call a declared operation whose writes land with the move; `runs`: a run may be opened apart from any record, as an operation needing agreement opens one for each invocation — without it, such an operation is refused when its bundle is installed), whether a rule holds against software that ignores it (`server`) or only on screens that apply it (`peers`), whether a move’s evidence is sealed, and what happens when two moves out of a step are both agreed (`stall`: neither happens until somebody withdraws; `first`: the earlier wins). Null without workflows. Fixed for the backend, so it promises no freshness.',
        events: ['workflows'],
      },
      {
        path: 'workflows.list',
        definedBy: 'workflows/definition.md',
        kind: 'state',
        loads: true,
        group: 'content',
        shape:
          '{ name: string, label: string, editable: boolean, records: number, running: number, archived: boolean, entities: string[], steps: { name: string, label: string, final: boolean }[], moves: { from: string, to: string }[] }[]',
        description:
          'Every workflow in the space, put-away ones included (`archived`), by label. `entities` are the kinds of record one may be started on, empty for any; `records` how many are going through it, `running` how many of those are not at a final step (one nothing leaves). `steps` and `moves` are empty until its definition has been read. `editable` says the host’s own editor can write it; the task workflow never is, since the task states write it.',
        events: ['workflows', 'runs'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'workflows.runs',
        definedBy: 'workflows/moves.md#watching-and-history',
        kind: 'state',
        group: 'content',
        shape: `Record<string, ${RUN}[]>`,
        description:
          'By workflow, every record going through each workflow not put away, as the backend reports it: where it stands (null where the backend cannot say yet), when it started and last saw activity (milliseconds since the epoch, where known), the moves asked for out of where it stands and who asked, and whether two agreed moves have left it stuck. A workflow is absent until its first answer. The task workflow’s runs are what `arrangedBoard` takes as `runs`.',
        events: ['runs'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'workflows.byRecord',
        definedBy: 'workflows/moves.md#watching-and-history',
        kind: 'state',
        group: 'content',
        shape: `Record<string, { workflow: string, label: string, state: string | null, stateLabel: string, waiting: number, stalled: boolean, next: { name: string, label: string }[], asks: ${ASK}[] }[]>`,
        description:
          'By record id, every workflow not put away the record is going through — the task workflow included — and where it stands in each: the moves it may be asked to make from there (`next`, empty until the definition is read) and each move asked for, with whether this person asked (`mine`). What a card’s chips and an inspector read.',
        events: ['runs'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'workflows.details',
        definedBy: 'workflows/definition.md',
        kind: 'state',
        loads: true,
        group: 'content',
        shape: `Record<string, { name: string, label: string, hint: string, entities: string[], editable: boolean, archived: boolean, rule: 'next' | 'next-and-back' | 'any', definition: { name: string, entities: string[], hint?: string, states: { name: string, requires?: Record<string, unknown>[], hint?: string, onComplete?: { call: string, args?: Record<string, unknown> } }[], transitions: { from: string, to: string, name?: string }[] }, steps: ${STEP}[], transitions: { from: string, to: string, fromLabel: string, toLabel: string }[], records: { id: string, record: string, title: string, kind: string, startedAt: string, state: string | null, stateLabel: string, stalled: boolean, waiting: ${ASK}[], walk: { name: string, label: string, at: 'done' | 'current' | 'ahead' }[], next: { name: string, label: string }[] }[], recordsStatus: ${READ_STATUS_SHAPE} }>`,
        description:
          'By name, every workflow not put away, once its definition is read: the definition as stored (what an editor opens it from, `workflowDraftOpen`), each step with what entering it takes in words, every move it allows (`transitions`), the sequence rule its moves follow (`next`: only forward, one step at a time; `next-and-back`: and one back; `any`: anywhere), and each record going through it, newest first, as a walk — the steps taken, the one it is at, the ones ahead — with what it is called, the moves waiting on it and where it may go next. How it is drawn as lanes is not state: `workflowLanes` lays a definition out. `recordsStatus` is the records’ read status.',
        events: ['workflows', 'runs'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'workflows.active',
        definedBy: 'workflows/moves.md#watching-and-history',
        kind: 'state',
        group: 'content',
        shape:
          '{ id: string, workflow: string, label: string, record: string, title: string, kind: string, state: string | null, stateLabel: string, lastActivity: string, waiting: number, stalled: boolean }[]',
        description:
          'What is going on: every record still going through a workflow it can be started on — not at a final step — across all of them, the one with the latest activity first (by when it started, where the backend cannot say), a record in two workflows two rows. `lastActivity` is an ISO date, empty where unknown. The task workflow is not among them: the board is where a task is.',
        events: ['runs'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'workflows.moves',
        definedBy: 'workflows/moves.md#watching-and-history',
        kind: 'state',
        group: 'content',
        shape:
          'Record<string, Record<string, { from: string, to: string, fromLabel: string, toLabel: string, approvers: string[], at: number | null, when: string, evidence: string[], note: string }[]>>',
        description:
          'By workflow, then by record id, the moves a record has made, oldest first: from where to where, who agreed, when (`when` as an ISO date, empty where the backend cannot say), the records cited as evidence and any note. Read from the backend when `loadMoves` asks, so a record is absent until it has been asked for, and it is read again by asking again.',
        events: ['moves'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'workflows.start',
        definedBy: 'workflows/moves.md#entering-a-workflow',
        kind: 'action',
        group: 'content',
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
        ],
        description:
          'Starts a record on a workflow, at its first step. Refused for the task workflow, which a task enters by its first move.',
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.move',
        definedBy: 'workflows/moves.md#asking-for-a-move',
        kind: 'action',
        group: 'content',
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
          { name: 'to', type: 'string' },
          { name: 'note', type: 'string', optional: true },
        ],
        description:
          "Asks for a record to move to a step, and ends as the ask came to: done once it has moved (or already stood there); pending with `why` `approvals` while it is recorded and short of agreement, `unconfirmed` while the engine has not answered (it usually carries on), `stalled` while two agreed moves wait for one to be withdrawn, `held` when this ask agreed a move into a final step that calls an operation and completing it was refused to this person or the operation failed (`message` says which; the ask is recorded, and somebody who may complete it moves the record by asking); refused with `why` `not-allowed` (no move from where it stands to there) or `unmet` (what the step asks to be there is not). Each carries `outcome`, the engine's own word (`moved`, `already-there`, `waiting`, `already-approved`, `slow`, …). `record` may instead be a run opened apart from a record, as `canAt()` gives it (`run`), to agree with an invocation of an operation needing agreement. The same call whether this person is first to ask or agreeing with somebody who did, and it replaces any vote of theirs against the move. A task's state is read from its run once it has one, so a move through the task workflow writes nothing to the task; a board that also places the card does it in `onSuccess`, keeping the state (`keepState`).",
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.reject',
        definedBy: 'workflows/moves.md#voting-against',
        kind: 'action',
        group: 'content',
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
          { name: 'to', type: 'string' },
        ],
        description:
          "Votes against a move somebody has asked for, as this person's last vote on it: an ask of theirs for the same move goes. Ends pending with `why` `approvals` once recorded; refused with `why` `not-asked` when nobody has asked for that move, or by the space's rules, which judge it as a vote (`<workflow>.<step>.vote`). Never moves the record. Whether a vote against stops a move is the step's rule: a count ignores it, a majority weighs it, `noVeto` is stopped by it.",
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.abstain',
        definedBy: 'workflows/moves.md#voting-against',
        kind: 'action',
        group: 'content',
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
          { name: 'to', type: 'string' },
        ],
        description:
          "Abstains on a move somebody has asked for — neither for nor against — as this person's last vote on it. As `reject` otherwise: an ask of theirs for the move goes, nobody having asked refuses `not-asked`, and it never moves the record.",
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.withdraw',
        definedBy: 'workflows/moves.md#withdrawing',
        kind: 'action',
        group: 'content',
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
        ],
        description:
          'Takes back every vote this person has on the moves a record is waiting on — for, against or abstaining. Never anybody else’s ask, nor a move that has happened.',
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.loadMoves',
        definedBy: 'workflows/moves.md#watching-and-history',
        kind: 'action',
        group: 'content',
        ambient: true,
        args: [
          { name: 'workflow', type: 'string' },
          { name: 'record', type: 'string' },
        ],
        description:
          'Reads the moves a record has made in a workflow into `moves`. Reads only, so it may run with nobody asking.',
        events: ['moves'],
      },
      {
        path: 'workflows.save',
        definedBy: 'workflows/definition.md#a-valid-definition',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'definition', type: 'WorkflowDefinition' },
          { name: 'isNew', type: 'boolean' },
        ],
        description:
          'Writes a workflow — a new one, or an edit of one by its name — as `workflowDefinition` of a draft says it, answering its name. Refused, with nothing written, for anybody who does not administer the space (`spaceSettings.canAdministerCurrentSpace`), for the task workflow, which the task states write, for one `editable` says the host cannot write, for a new one named like another, and for anything the backend’s capabilities cannot hold.',
        events: ['workflows', 'runs'],
      },
      {
        path: 'workflows.remove',
        definedBy: 'workflows/moves.md#removing-a-workflow',
        kind: 'action',
        group: 'space-settings',
        args: [{ name: 'name', type: 'string' }],
        description:
          'Deletes a workflow nothing is going through. Refused as `save` is, and for one a record is still in: put that away instead (`ops.core.setWorkflowArchived`), which keeps its records.',
        events: ['workflows', 'runs'],
      },
    ],
    events: [
      {
        name: 'workflows',
        changes: ['workflows.workflowsAvailable', 'workflows.capabilities', 'workflows.list', 'workflows.details'],
        description:
          'A workflow was made, changed, put away, brought back or removed, or its definition was read; or a different space is on screen.',
      },
      {
        name: 'runs',
        changes: ['workflows.list', 'workflows.runs', 'workflows.byRecord', 'workflows.details', 'workflows.active'],
        description:
          'A record was started on a workflow, a move was asked for, agreed, withdrawn or made, or a record was named; or a different space is on screen.',
      },
      {
        name: 'moves',
        changes: ['workflows.moves'],
        description: 'A record’s moves were read; or a different space is on screen.',
      },
    ],
  },
  {
    id: 'history',
    namespace: 'history',
    version: '0.1.0',
    title: 'History',
    description:
      'Undo and redo by key, of this person’s own acts. A template records an act by invoking an operation with `{ history: key }` (and `label`, and `coalesce` for acts that are one, such as the steps of a drag), and the host remembers what undoes it: each write the run made, guarded by what it left. An undo is a new write of this person’s own, judged as the same writes made by hand would be, never a rollback of anybody else’s. It is replayed whole or not at all: where anything it would put back has changed since, nothing is written, the person is told, and nothing older is undone on that press. A key is the template’s own (`canvas:<id>`): another template cannot read or press it, and it is kept per space. A run that deletes something it cannot make again clears its key. Nothing here can replay an arbitrary set of writes; the host only ever replays what a run of this person’s recorded.',
    members: [
      {
        path: 'history.of',
        kind: 'state',
        group: 'content',
        shape: 'Record<string, { canUndo: boolean, canRedo: boolean, undoLabel: string, redoLabel: string }>',
        description:
          'Each of this template’s keys holding anything, by the key it was recorded under: whether a press of undo or redo there would do something, and the label of the act it would undo or redo. A key holding nothing is absent, so read `history.of[key].canUndo ?? false`. Somebody else’s writes never change it.',
        events: ['history'],
        freshness: { own: 'held', peers: 'live' },
      },
      {
        path: 'history.undo',
        kind: 'action',
        group: 'content',
        args: [{ name: 'key', type: 'string' }],
        description:
          'Puts back this person’s latest act under `key`, whole. Where it no longer applies as a whole it is dropped, the person is told, and nothing else is undone.',
        events: ['history'],
      },
      {
        path: 'history.redo',
        kind: 'action',
        group: 'content',
        args: [{ name: 'key', type: 'string' }],
        description: 'Does again the latest act undone under `key`, whole, or drops it as undo does.',
        events: ['history'],
      },
    ],
    events: [
      {
        name: 'history',
        changes: ['history.of'],
        description: 'An act was recorded, undone, redone, dropped or forgotten under one of the template’s keys.',
      },
    ],
  },
  {
    id: 'shell',
    namespace: 'shell',
    version: '0.9.0',
    title: 'Shell',
    description:
      'The app’s own chrome, for an app that draws it: the person’s spaces in their order, the host’s conversation with the assistant and its editor’s ways in, the views the host opens above everything (its settings, the person’s profile, its About, and the app’s own pages), the panel of the space’s settings, the host’s dialogs for making and joining a space and for editing a model, and the launchers of the modules available here. A host that draws no app chrome — one that only draws spaces — does not provide it, so a template drawing a button from here gates it on `{ $: "shell" }`, which reads true only where the host provides the contract. Opening anything needs somebody asking; closing does not, since it takes nothing away.',
    members: [
      {
        path: 'shell.spaces',
        kind: 'state',
        group: 'spaces',
        shape:
          "{ id: string, spaceId: string, recordId: string, name: string, description: string, avatar: string, hue?: number, kind: 'personal' | 'shared' | 'foreign' | 'joinable', loading: boolean, canAdminister: boolean | null, discovery: 'listed' | 'hidden', location: { latitude?: number, longitude?: number, city?: string, country?: string, countryCode?: string } | null, defaultTemplateId: string, defaultThemeId: string }[]",
        description:
          'The person’s spaces, in the order they keep them: every space they hold, a row each, then the ones their order does not name yet in the order the host came to hold them. Where the host offers a space everybody may join and the person has not, a row for joining it comes first (`kind` `joinable`, known by its `spaceId`, with no `recordId`). `id` is the person’s own id for the space, `spaceId` the one it is reached at — `navigation.navigateToSpace` takes either. `kind` is `shared` or `personal` for a space, and `foreign` for something held that is not one yet, which includes a space whose own record has not been read, while `loading` says so. `hue` is the hue, 0 to 359, the space chose for its generated tile and cover, absent where it chose none: `seededCover(space.id, space.hue)` draws its cover. `canAdminister` says the person administers the space, as `spaceSettings.canAdministerCurrentSpace` defines it, and is `null` while the host has not yet read that space’s rules; a host reads them when something offers that space’s settings, never all at once. A row carries no link for reaching the space from outside. A template filters the rows (by `kind`) or sorts them again; the order itself is the host’s to keep. Which spaces there are, and this person’s own changes to one, arrive live; a change somebody else makes to a space arrives at the latest when that space is next on screen. Granted as `spaces`, apart from the rest of `shell`: a space template sees only the space it is in, so it is held by the app’s own chrome, and by an app or a built-in that the person or the host let see which spaces they are in.',
        events: ['spaces'],
        freshness: { own: 'landed', peers: 'on-visit' },
      },
      {
        path: 'shell.activeView',
        kind: 'state',
        group: 'navigation',
        shape: 'string',
        description:
          'The view open above everything: `settings`, `profile`, `about`, one of the app’s own pages by its id, or another view of the host’s own. Empty while none is.',
        events: ['view'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.viewPath',
        kind: 'state',
        group: 'navigation',
        shape: 'string | null',
        description:
          'Where inside the open view it stands, as a path without its query (`/users`, `/spaces/space`); null before the view has said. What the page answers as parameters stays the host’s. A rail lights the entry for one page of a view with it.',
        events: ['view'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.openView',
        kind: 'action',
        group: 'navigation',
        args: [
          { name: 'view', type: 'string' },
          { name: 'path', type: 'string', optional: true },
        ],
        description:
          'Opens a view above everything: `settings`, `profile`, `about` (the app’s own About page where it has one), or one of the app’s own pages by its id. Any other id opens nothing. `path`, where given, opens it at that page inside the view (`/users`); without it the view opens where it last stood.',
        events: ['view'],
      },
      {
        path: 'shell.closeView',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description: 'Closes the view open above everything, if one is.',
        events: ['view'],
      },
      {
        path: 'shell.spaceSettingsOpen',
        kind: 'state',
        group: 'navigation',
        shape: 'boolean',
        description: 'The panel of the space’s settings is open.',
        events: ['spaceSettings'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.openSpaceSettings',
        kind: 'action',
        group: 'navigation',
        args: [
          { name: 'section', type: 'string', optional: true },
          { name: 'focus', type: 'string', optional: true },
        ],
        description:
          'Opens the panel of the space’s settings at a section — `about`, `people`, `vocabulary`, `features` or `workflows` — and, where given, at one thing in it: a word of the vocabulary by its id, a workflow by its name. A section the host does not have opens the top one. What the panel then lets the person change is decided inside it, not by whoever opened it.',
        events: ['spaceSettings'],
      },
      {
        path: 'shell.closeSpaceSettings',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description: 'Closes the panel of the space’s settings.',
        events: ['spaceSettings'],
      },
      {
        path: 'shell.appSettingsOpen',
        kind: 'state',
        group: 'navigation',
        shape: 'boolean',
        description:
          'The person’s own settings are open as a panel beside the space. Only where the app in use places no Settings page of its own; there `shell.openView` opens that page.',
        events: ['appSettings'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.appSettingsPath',
        kind: 'state',
        group: 'navigation',
        shape: 'string',
        description:
          'Where in that panel the person is — a settings path such as `/appearance` — kept while it is closed.',
        events: ['appSettings'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.openAppSettings',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'path', type: 'string', optional: true }],
        description:
          'Opens the person’s settings as a panel beside the space, at a settings path where given (`/appearance`, `/devices`). `shell.openView` with `settings` comes here too wherever the panel is what Settings is.',
        events: ['appSettings'],
      },
      {
        path: 'shell.toggleAppSettings',
        kind: 'action',
        group: 'navigation',
        args: [],
        description: 'Opens the settings panel where it is closed and closes it where it is open — for a launcher.',
        events: ['appSettings'],
      },
      {
        path: 'shell.closeAppSettings',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description: 'Closes the settings panel.',
        events: ['appSettings'],
      },
      {
        path: 'shell.assistantOpen',
        kind: 'state',
        group: 'navigation',
        shape: 'boolean',
        description:
          'The assistant is open: the agent that builds a space while somebody talks to it, one panel for the whole app holding the person’s own conversations and each space’s. It opens by itself on a space that is new and nothing has been built in, unless the person closed it there.',
        events: ['assistant'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.assistantNotice',
        kind: 'state',
        group: 'navigation',
        shape: '"unread" | "waiting" | null',
        description:
          'Whether any of the assistant’s conversations has something the person has not seen: `unread` for a reply that came back while they were elsewhere, `waiting` for a question or options it waits on them for, which wants a stronger mark. Null for nothing. For a dot on the way into the assistant.',
        events: ['assistant'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.assistantNotices',
        kind: 'state',
        group: 'navigation',
        shape: 'Record<string, "unread" | "waiting">',
        description:
          'The same, by place: a space’s dataset id (a row of `shell.spaces` by its `id`), or `personal` for the person’s own conversations. A place with nothing unseen is absent. For a dot on a space’s face: `shell.assistantNotices[space.id]`.',
        events: ['assistant'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.openAssistant',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description:
          'Opens the assistant. Opening it asks it nothing: what it is asked is the person’s to type or say.',
        events: ['assistant'],
      },
      {
        path: 'shell.openAssistantWith',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'draft', type: 'string' }],
        description:
          'Opens the assistant on a new conversation with `draft` in its field, for the person to read and send: a search box’s question, carried over. Never sent from here, and only on a press: a template offers the words, the person asks.',
        events: ['assistant'],
      },
      {
        path: 'shell.closeAssistant',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description: 'Closes the assistant. A reply it is writing carries on.',
        events: ['assistant'],
      },
      {
        path: 'shell.toggleAssistant',
        kind: 'action',
        group: 'navigation',
        ambient: true,
        args: [],
        description: 'Opens the assistant where it is closed, and closes it where it is open.',
        events: ['assistant'],
      },
      {
        path: 'shell.openCreateSpace',
        kind: 'action',
        group: 'navigation',
        args: [],
        description:
          'Opens the host’s own dialog for making a space. Opening it makes nothing: the person fills it in and presses its button.',
        events: [],
      },
      {
        path: 'shell.openJoinSpace',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'link', type: 'string', optional: true }],
        description:
          'Opens the host’s own dialog for joining a space, holding `link` where one is given. Opening it joins nothing: the person presses its button.',
        events: [],
      },
      {
        path: 'shell.openRecordTypeEditor',
        kind: 'action',
        group: 'space-settings',
        ambient: true,
        args: [{ name: 'id', type: 'string', optional: true }],
        description:
          'Opens the host’s own dialog for a record type of the space: a new one, or the one `id` names (a row of `recordTypes.spaceDefined`). Opening it changes nothing: the person fills it in and presses its button, and the space’s rules decide whether the write is allowed.',
        events: [],
      },
      {
        path: 'shell.openRecordTypeHints',
        kind: 'action',
        group: 'space-settings',
        ambient: true,
        args: [{ name: 'entity', type: 'string' }],
        description:
          'Opens the host’s own dialog for the words that tell a pass reading a conversation how to understand a kind, in this space: a community’s own record type, or a built-in of `recordTypes.hintable`. Opening it changes nothing.',
        events: [],
      },
      {
        path: 'shell.deleteRecordType',
        kind: 'action',
        group: 'space-settings',
        args: [{ name: 'id', type: 'string' }],
        description:
          'Removes a record type of the space, by its `id` in `recordTypes.spaceDefined`. Records of it keep their data; the space no longer lists the record type, and nothing new can be made from it. A host asks the person before it runs it for a template.',
        events: [],
      },
      {
        path: 'shell.updateRecordType',
        kind: 'action',
        group: 'space-settings',
        args: [
          { name: 'id', type: 'string' },
          {
            name: 'changes',
            type: "{ label?: string, icon?: string, description?: string, hint?: string, adoption?: 'ask' | 'auto' | 'never' }",
          },
        ],
        description:
          'Changes what a record type of the space says about itself, by its `id` in `recordTypes.spaceDefined`, without opening its editor: `label` (what a person reads it as), `icon`, `description`, `hint` (the words a pass reading a conversation is told about it) and `adoption` (what that pass does with a record of this kind it finds: `ask` puts it before a person as a suggestion, `auto` writes it as a record, `never` does not look for it). A key left out stays as it is. Its fields and name are not touched. Raises its version; the space’s rules decide whether the write is allowed.',
        events: [],
      },
      {
        path: 'shell.reorderSpaces',
        kind: 'action',
        group: 'spaces',
        args: [{ name: 'ids', type: 'string[]' }],
        description:
          'Keeps the person’s spaces in a new order, by row `id`: the order `spaces` lists them in from then on. Ids it does not hold are left out, and spaces it holds that the list does not name keep their place after the ones it does. Private to the person: nobody else’s list changes.',
        events: ['spaces'],
      },
      {
        path: 'shell.holarchy',
        kind: 'state',
        group: 'spaces',
        shape:
          '{ stage: { width: number, height: number }, spaces: { id: string, x: number, y: number, r: number, insideOf: string[], inside: string[] }[], lines: { parent: string, child: string, paths: string[] }[], current: string, entering: string, arriving: string }',
        description:
          'The person’s spaces as a graph, for an app that draws them so. A space may be inside any number of others — one is inside another when the other holds a record of it, which every member of the other reads — so there is no root and no tiers, only lines. `spaces` has an entry for each space the person holds, keyed by `id`, the same `id` as its row in `shell.spaces` (which carries its name and picture), placed by a force layout on a `stage` of the size given: `x` and `y` its centre and `r` its orb’s radius, in the stage’s own pixels, for the app to scale to the window. `insideOf` is the ids of the spaces it is directly inside and `inside` the ids of the spaces directly inside it, which is how a space’s own settings list them. `lines` has one entry for each "inside" line, `child` inside `parent`, with `paths`: three stripes along one curve as SVG path data on the stage, for a `we-shape` the stage’s size. `current` is the id of the space on screen, empty where there is none, for the app to light. `entering` is the id of the space `shell.enterSpace` is going into while it zooms and then fades out over the space’s canvas, and empty otherwise. `arriving` is the id of the space on screen for a moment after `shell.showHolarchy`, and empty otherwise. Placement is the same for the same spaces and lines, and moves when one is made, joined, left, put inside another or taken out.',
        events: ['spaces'],
        freshness: { own: 'landed', peers: 'live' },
      },
      {
        path: 'shell.enterSpace',
        kind: 'action',
        group: 'spaces',
        args: [{ name: 'id', type: 'string' }],
        description:
          'Goes into a space of `shell.holarchy`, by its `id`, after a zoom: `holarchy.entering` names the space for the length of the zoom (a little over half a second), then the address changes to the space, the picture fades out over its canvas for a moment more, and `entering` is empty again. Does nothing while another zoom runs, or for an id the person does not hold.',
        events: ['spaces'],
      },
      {
        path: 'shell.showHolarchy',
        kind: 'action',
        group: 'spaces',
        args: [],
        description:
          'Draws the holarchy from the space on screen, as the zoom into a space played in reverse: `holarchy.arriving` names that space for a moment, so the picture is drawn zoomed in on its orb, and then clears, which a transition on the picture answers by settling it. Does nothing where no space is on screen, or while it is already arriving.',
        events: ['spaces'],
      },
      {
        path: 'shell.openChat',
        kind: 'action',
        group: 'view-state',
        args: [
          {
            name: 'request',
            type: '{ datasetId?: string, spaceName?: string, draft?: string, prefill?: string }',
            optional: true,
          },
        ],
        description:
          'Opens the host’s conversation with the assistant: the one about the space on screen, or the app’s own with no space named. Words a template gives (`draft` or `prefill`) are put in the composer for the person to read and send, never sent: a template asks, a person sends. From a space’s template the conversation is always the space on screen’s, whatever `datasetId` says or leaves out, so such a template names none; a host drawing app chrome may name another space, or none for the app’s own.',
        events: [],
      },
      {
        path: 'shell.startFork',
        kind: 'action',
        group: 'appearance',
        ambient: true,
        args: [],
        description:
          'Opens the host’s own dialog for naming a copy of the template on screen. Opening it copies nothing: the person names the copy and presses its button.',
        events: [],
      },
      {
        path: 'shell.startFresh',
        kind: 'action',
        group: 'appearance',
        ambient: true,
        args: [],
        description:
          'Opens the host’s own dialog for naming a new, empty template. Opening it makes nothing: the person names it and presses its button.',
        events: [],
      },
      {
        path: 'shell.startView',
        kind: 'action',
        group: 'appearance',
        ambient: true,
        args: [{ name: 'slot', type: '{ id, label, accepts }' }],
        description:
          'Opens the host’s own dialog for naming a new view for a view slot — a row of the slots the space template marks. Once named, the view is made drawing what the slot hands over, shown in the slot for this reader and edited there. Opening it makes nothing.',
        events: [],
      },
      {
        path: 'shell.editView',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'id', type: 'string' }],
        description:
          'Opens the host’s editor on a view where the space draws it — the way back to one made for a slot. A built-in view or page (a module’s too) is first copied into the space and the copy edited (a section’s copy takes its place for every member; a slot’s page stays and its copy is a new view, shown in that slot for this reader); only whoever runs the space may. Answers whether it opened.',
        events: [],
      },
      {
        path: 'shell.enterTemplateEditing',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'action', type: "'edit' | 'fork' | 'fresh'", optional: true }],
        description:
          'Opens the host’s editor on the template on screen (`edit`, the default), or the dialog for a copy (`fork`) or a new one (`fresh`). Answers whether an editing session opened: asking to edit one the person may not change, a built-in, offers its copy instead. Saving is the editor’s own controls’.',
        events: [],
      },
      {
        path: 'shell.enterThemeEditing',
        kind: 'action',
        group: 'appearance',
        args: [{ name: 'themeId', type: 'string', optional: true }],
        description:
          'Opens the host’s theme editor on a theme by its id, else on the one being edited, else on the theme on screen. Saving is the editor’s own controls’.',
        events: [],
      },
      {
        path: 'shell.startThemeFork',
        kind: 'action',
        group: 'appearance',
        ambient: true,
        args: [{ name: 'themeId', type: 'string', optional: true }],
        description:
          'Opens the host’s own dialog for naming a new theme, a copy of the one named, or of the theme on screen without one. Opening it makes nothing.',
        events: [],
      },
      {
        path: 'shell.moduleLaunchers',
        kind: 'state',
        group: 'navigation',
        shape: '{ id: string, icon: string, label: string, active: boolean, busy: boolean, concealed: boolean }[]',
        description:
          'A launcher for each panel a module available here asks a button for, then each launcher a module declares beside its panels, in the order the modules are listed. `active` says its panel is open (or the module says it is doing what the launcher starts), `busy` that the module is working in the background, `concealed` that its panel is open where nobody can see it. Ordering or grouping them further is the template’s.',
        events: ['modules'],
        freshness: { own: 'held', peers: 'on-visit' },
      },
      {
        path: 'shell.launchModule',
        kind: 'action',
        group: 'navigation',
        args: [{ name: 'id', type: 'string' }],
        description:
          'Presses a launcher, by its row’s id: opens its panel, closes it where it is open and in sight, brings it into sight where it is open and hidden, or does what the module’s own launcher does.',
        events: ['modules'],
      },
    ],
    events: [
      {
        name: 'spaces',
        changes: ['shell.spaces', 'shell.holarchy'],
        description:
          'A space was made, joined, left or put in another place in the person’s order, what a space says of itself was read or changed, or whether the person administers it was read.',
      },
      {
        name: 'view',
        changes: ['shell.activeView', 'shell.viewPath'],
        description: 'A view above everything was opened or closed, or moved to another of its pages.',
      },
      {
        name: 'spaceSettings',
        changes: ['shell.spaceSettingsOpen'],
        description: 'The panel of the space’s settings was opened or closed.',
      },
      {
        name: 'appSettings',
        changes: ['shell.appSettingsOpen', 'shell.appSettingsPath'],
        description: 'The person’s settings panel was opened or closed, or moved to another of its pages.',
      },
      {
        name: 'assistant',
        changes: ['shell.assistantOpen', 'shell.assistantNotice', 'shell.assistantNotices'],
        description:
          'The assistant was opened or closed, or one of its conversations came to have, or stopped having, something the person has not seen.',
      },
      {
        name: 'modules',
        changes: ['shell.moduleLaunchers'],
        description:
          'A module became available or stopped being, a panel opened or closed, or a module changed what a launcher says; or a different space is on screen.',
      },
    ],
  },
];
