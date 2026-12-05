/**
 * Taking back a post, a message or a reply — one handler every surface that offers "delete" uses.
 *
 * `core.deletePost` takes back your own: its blocks and the post, by own deletes, so it is not a
 * destructive act and nobody is asked. It refuses when somebody else has built on the post — replied
 * to it, is on it, reacted to something in it — because those are theirs. Then, for whoever the
 * space's policy lets delete anybody's post, the handler goes on to the moderator's delete
 * (`core.deleteRecords`), which is destructive, so the host asks first. Anybody else has been told
 * why it was refused, and nothing more happens.
 */
import type { SchemaProp } from '@we/schema-shared';

/**
 * A post's blocks as `core.deletePost` takes them — `{ entity, id }` each — from a row whose
 * `children` are included (each carries the entity it was read as). A surface whose row does not
 * hold them names none, and the host reads them before the operation runs.
 */
export const postParts = (row: string): string =>
  `(${row}.children ?? []).filter(c, c.id && c.__subjectClass).map(c, { entity: c.__subjectClass, id: c.id })`;

/**
 * Whether the viewer may delete a post somebody else wrote — a moderator, or anybody in an open
 * space. What a surface gates a delete on another person's post with.
 */
export const MAY_DELETE_ANY_POST =
  "can({ policy: spaceSettings.policy, action: 'CollectionBlock.delete', record: { author: '' } })";

/** A moderator's delete of a post and its blocks: destructive, so the host asks first. */
const moderatorDelete = (post: string, parts: string, onDeleted: SchemaProp[]): SchemaProp => ({
  $invoke: 'ops.core.deleteRecords',
  args: [{ $: `{ records: concat([{ entity: 'CollectionBlock', id: ${post} }], ${parts}) }` }],
  ...(onDeleted.length && { onSuccess: onDeleted }),
});

/**
 * The handler that takes back a post: `post` is an expression for its id, `parts` one for its blocks
 * (`postParts` of a row with its children included; none, absent). `onDeleted` runs once it has gone,
 * by either path.
 *
 * `author`, an expression for who wrote it, lets a surface offer the delete on somebody else's post
 * too (gated on {@link MAY_DELETE_ANY_POST}): pressed on one, it goes straight to the moderator's
 * delete. `core.deletePost` would only refuse it (`notOwn`), and say so, before the host asked.
 */
export function deletePost(
  target: { post: string; parts?: string; author?: string },
  onDeleted: SchemaProp[] = [],
): SchemaProp {
  // Left out when the surface holds none: the host reads the post's blocks itself then.
  const parts = target.parts ?? '[]';
  const own = takeBack(target, parts, onDeleted);
  if (!target.author) return own;
  return {
    $if: {
      condition: { $: `${target.author} in identity.ownDids` },
      then: own,
      else: moderatorDelete(target.post, parts, onDeleted),
    },
  };
}

/** Your own post taken back, or, when others built on it, the moderator's delete for whoever may. */
function takeBack(target: { post: string; parts?: string }, parts: string, onDeleted: SchemaProp[]): SchemaProp {
  return {
    $invoke: 'ops.core.deletePost',
    args: [{ $: target.parts ? `{ post: ${target.post}, parts: ${target.parts} }` : `{ post: ${target.post} }` }],
    ...(onDeleted.length && { onSuccess: onDeleted }),
    onError: [
      {
        $if: {
          condition: { $: `result.code == 'othersBuiltOnIt' && ${MAY_DELETE_ANY_POST}` },
          then: moderatorDelete(target.post, parts, onDeleted),
        },
      },
    ],
  };
}
