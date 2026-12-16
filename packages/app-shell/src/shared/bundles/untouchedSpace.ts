/**
 * Whether anybody has made anything of a space yet: no design of its own beyond the one it started
 * on, and nothing posted or said in it.
 *
 * Asked before an app is put into a space, to decide how to suggest it: changing what everybody
 * sees is the obvious thing to do to a space nobody has used, and a surprise in one they have. Only a
 * suggestion, so a space that cannot be read answers as one in use.
 */
import type { DatasetProxy } from '@we/entities';
import { CollectionBlock, Template } from '@we/entities';

/** What people put into a space by using it. A starter makes channels, boards and canvases, never these. */
const MADE_BY_USE = ['post', 'message'];

export async function isUntouchedSpace(handle: DatasetProxy): Promise<boolean> {
  try {
    const templates = await Template.findAll(handle);
    if (templates.some((template) => template.origin !== 'starter' || (template.version || 1) > 1)) return false;
    for (const kind of MADE_BY_USE) if (await CollectionBlock.findOne(handle, { where: { kind } })) return false;
    return true;
  } catch {
    return false;
  }
}
