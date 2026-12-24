/**
 * WE's own app contracts: what only WE provides to a template, under `weApp.<area>`.
 *
 * The neutral contracts (`navigation`, `spaceSettings`, …) describe host state any host can provide,
 * and are specified for another host to implement. These describe WE's own app — signing in, its
 * keys and devices, the node it runs, its library, its dock — which a template may still use, but
 * which ties it to WE. A template naming one says so in `meta.requires.contracts` by the contract's
 * id, and an install listing says "needs WE".
 *
 * **One root, `weApp`.** The Template spec makes `we-` the core element namespace; a host prefix of
 * `we` would make the name mean both. `weApp.session.logout` is WE's app; `we-button` is the core.
 *
 * **Ids are IRIs** (`we://app/<area>`), so they cannot collide with another host's contract of the
 * same short name; the namespace is what a template writes in its expressions.
 *
 * **Members are WE's.** Which store holds each member is the host's table (`WE_APP_HOMES` in the
 * template surface); each member keeps the capability group it is granted under there. The members
 * of each contract, with their descriptions, are in the generated context (`contextData`). These are
 * drafts at `0.x`, like every contract one host implements, and change with WE.
 */

/** The root every WE app contract is reached under. */
export const WE_APP_ROOT = 'weApp';

/** One of WE's app contracts. */
export interface WeAppContract {
  /** The globally unique id `meta.requires.contracts` names it by: `we://app/<area>`. */
  id: string;
  /** What a template writes: `weApp.<area>`. */
  namespace: string;
  /** The area alone, the segment after `weApp.`. */
  area: string;
  version: string;
  title: string;
  description: string;
}

const contract = (area: string, title: string, description: string): WeAppContract => ({
  id: `we://app/${area}`,
  namespace: `${WE_APP_ROOT}.${area}`,
  area,
  version: '0.1.0',
  title,
  description,
});

export const WE_APP_CONTRACTS: readonly WeAppContract[] = [
  contract(
    'start',
    'Start',
    'The screen WE opens on before anybody is signed in: which stage it is at, the ways in, and the node it is connecting to.',
  ),
  contract(
    'session',
    'Session and accounts',
    'Who is signed in on this device, signing in and out, and the accounts this device holds.',
  ),
  contract(
    'keys',
    'Keys',
    'The signed-in person’s identity key: whether they have one, its history, and making or changing it.',
  ),
  contract(
    'people',
    'People',
    'The people a person knows by a relationship credential: making one in person, checking one, and what a space asks of a newcomer (vouches).',
  ),
  contract(
    'guardians',
    'Guardians',
    'The people who can help a person recover their identity: the guardians chosen, the change that waits, and the requests to approve.',
  ),
  contract(
    'devices',
    'Devices',
    'The devices and servers a person signs in from, linking and unlinking them, and the master key.',
  ),
  contract(
    'host',
    'Host',
    'A host the person’s identity lives on: what they use there, leaving it, exporting and importing their data, and, on a host this computer runs, who may join, the invites and the people.',
  ),
  contract(
    'runtime',
    'Runtime',
    'The node WE runs on: its languages, trusted agents, authorised apps, network, logs, backups and configuration.',
  ),
  contract(
    'ai',
    'AI',
    'The language models WE uses: the models and endpoints configured, a local model, and the tasks they run.',
  ),
  contract(
    'recordTypes',
    'Record types',
    'Defining a community’s own record types: the record type wizard, its draft, and the hints an interpretation pass reads.',
  ),
  contract(
    'templates',
    'Templates',
    'The templates this person holds: installing, removing and choosing them, the app template, and safe mode.',
  ),
  contract(
    'themes',
    'Themes',
    'The themes this person holds: installing, removing and choosing them, and how WE follows the system’s theme.',
  ),
  contract(
    'bundles',
    'Apps and bundles',
    'Installing and removing apps (bundles), setting one up in a space, publishing a space, and the examples.',
  ),
  contract(
    'editor',
    'Editor',
    'WE’s editor around a template or theme: its picker for a new one, and opening and closing its panels.',
  ),
  contract('apps', 'Apps', 'The apps WE runs beside its own spaces, and which is active.'),
  contract(
    'content',
    'Content gestures',
    'What WE does for a canvas or a feed that no declared operation does yet: drops, a card composed on a canvas, a tree’s own undo, a connection’s route.',
  ),
  contract(
    'layout',
    'Layout',
    'WE’s dock: moving, resizing, snapping and stowing panels, and the layout a person saves.',
  ),
  contract(
    'chrome',
    'Chrome',
    'WE’s own dialogs and prompts — joining, confirming a destructive action, leaving — and copying text.',
  ),
  contract(
    'spaces',
    'Spaces',
    'The spaces this person holds and the ones WE keeps for itself: making, joining, sharing and removing one, its status and log.',
  ),
  contract(
    'activity',
    'Activity',
    'What happened to this person across the spaces they are in: answers, mentions and who is coming to their events, and how far they have read.',
  ),
  contract(
    'messages',
    'Messages',
    'Conversations with people outside any space: the list, requests from people this person shares no space with, one conversation open, and saying, changing, taking back and reacting to its lines.',
  ),
  contract(
    'policy',
    'Policy',
    'Changing a space’s rules and roles, which WE’s settings page offers its administrators.',
  ),
  contract(
    'profile',
    'Profile',
    'This person’s own profile as WE asks for it: their name at first run and a picture waiting to be saved.',
  ),
];

/** WE's app contracts by namespace (`weApp.session`). */
export const WE_APP_NAMESPACES: ReadonlyMap<string, WeAppContract> = new Map(
  WE_APP_CONTRACTS.map((c) => [c.namespace, c]),
);

/** WE's app contracts by id (`we://app/session`). */
export const WE_APP_CONTRACT_OF: ReadonlyMap<string, WeAppContract> = new Map(WE_APP_CONTRACTS.map((c) => [c.id, c]));

/** The WE app contract a path names (`weApp.session.logout`), or undefined. */
export function weAppContractOf(path: string): WeAppContract | undefined {
  const [root, area] = path.split('.');
  return root === WE_APP_ROOT && area ? WE_APP_NAMESPACES.get(`${WE_APP_ROOT}.${area}`) : undefined;
}
