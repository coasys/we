/**
 * WE's own chrome pieces an app template places by name — `{ type: '$part', props: { id: 'host.sidebar' } }`.
 *
 * Declared here, in the schema vocabulary, so the validator can check an app template's placements
 * the way it checks a module's parts; the host maps each id to the piece it draws. Only an app
 * template places them — an app's chrome, its sign-in screen, its space gate, its space panel or its create-space dialog, each judged as one: a
 * space's template placing the sidebar would draw a second one.
 */
export const HOST_PART_IDS = [
  'host.sidebar',
  'host.rail',
  'host.signIn.form',
  'host.signIn.accounts',
  'host.spaceGate.join',
  'host.spaceGate.initialize',
  'host.spacePanel.settings',
  'host.createSpace.form',
] as const;

export type HostPartId = (typeof HOST_PART_IDS)[number];

export const isHostPartId = (id: string): id is HostPartId => (HOST_PART_IDS as readonly string[]).includes(id);

/**
 * Each host part as a requirement: what it must do wherever a host draws it, and the version of that
 * requirement. A template lists the parts it places in `meta.requires.parts` (`requiresShape.ts`) at a
 * range of these versions; a host provides a part by meeting its requirement, in its own drawing.
 * Adding to what a part must do is a minor version, changing or removing it a major.
 */
export const HOST_PARTS: Readonly<Record<HostPartId, { version: string; requirement: string }>> = {
  'host.sidebar': {
    version: '1.0.0',
    requirement:
      'Lists the spaces the person holds and lets them open one, make one and join one; shows which is open.',
  },
  'host.rail': {
    version: '1.0.0',
    requirement:
      "Offers the host's panels and launchers for the space on screen, and the person's own account and settings.",
  },
  'host.signIn.form': {
    version: '1.0.0',
    requirement:
      'Signs a person in, or makes them an account, by whatever methods the host has; ends with a session or says why not.',
  },
  'host.signIn.accounts': {
    version: '1.0.0',
    requirement: 'Lists the accounts this device holds and signs into the one chosen.',
  },
  'host.spaceGate.join': {
    version: '1.0.0',
    requirement: 'Joins the space at the address on screen for a person not yet in it, or says why it cannot.',
  },
  'host.spaceGate.initialize': {
    version: '1.0.0',
    requirement: 'Sets up a space the person holds that has not finished being made, or says why it cannot.',
  },
  'host.spacePanel.settings': {
    version: '1.0.0',
    requirement:
      "Shows and changes the open space's settings — its name and look, who is in it, its modules and its words — or says that no space is open.",
  },
  'host.createSpace.form': {
    version: '1.0.0',
    requirement:
      'Makes a new space from a name and the choices the person makes — who it is for, how it syncs and what it starts with — and opens it, or says why it could not.',
  },
};
