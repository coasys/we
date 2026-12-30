/**
 * What every vertical of the coasys-spaces suite stands on: one executor (multi-user, MCP on), one
 * served build of the app, one browser, and the model servers the executor uses. The world and the
 * vertical wrapper are `steps/world.mjs`, shared with the view suite; this file gives them this
 * suite's environment prefix, `COASYS_SPACES`, which ad4m's nightly sets. The variables are described
 * in `steps/world.mjs` and the README beside this file.
 *
 * - `SOCIAL_DNA_PACKAGE` — the social DNA package to install (see `dna.mjs`).
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sleep, until } from '@we/e2e';

import { createWorldContext } from '../steps/world.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

const context = createWorldContext({
  prefix: 'COASYS_SPACES',
  name: 'coasys-spaces',
  wav: join(HERE, 'fixtures', 'call.wav'),
});

export const { TIER, STUB, ARTIFACTS, SLOW, CALL_STEP, world, vertical } = context;

export const DNA_PATH = resolve(process.env.SOCIAL_DNA_PACKAGE ?? join(HERE, 'fixtures', 'software-team.dna.json'));

export { sleep, until };
