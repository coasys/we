/**
 * The vocabulary a new space starts with, read from the deployment's own starter — the one place
 * the defaults live — as a space store would hold it once the records were written.
 */
import { defaultSpaceStarter } from '@we/schema-shared';

import weSeed from '../../../we-seed.json';
import type { InvolvementTypeView } from '../src/shared/involvements';
import { orderInvolvementKinds } from '../src/shared/kernels/vocabularyOrder';
import type { WeSeedFile } from '../src/types/seed';

const records = defaultSpaceStarter((weSeed as unknown as WeSeedFile).spaceStarters)?.records ?? [];

/** The involvement kinds a new space is seeded with, resolved as `vocabulary.involvementKinds` reads them. */
export const SEEDED_INVOLVEMENT_TYPES: InvolvementTypeView[] = orderInvolvementKinds({
  kinds: records
    .filter((record) => record.entity === 'InvolvementType')
    .map((record) => ({ ...(record.fields as Record<string, unknown>), id: String(record.fields?.slug) })),
}).kinds;
