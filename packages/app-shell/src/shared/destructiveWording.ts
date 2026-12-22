/**
 * The words the host puts in front of a destructive action a template asked for.
 *
 * In `shared/` rather than beside the dialog that renders it, and not because of its size: it is a
 * pure function from a store path and its arguments to two sentences, with no reactivity, no store
 * and no DOM. Keeping it here makes it testable without mounting the shell — and the thing worth
 * testing is precisely that the sentences are *true of the request*, since a dialog saying "this
 * record" about seven of them is the guard misreporting the thing somebody is about to answer.
 */

import { describeEffects, describeOperation } from '@we/entities';

/**
 * What the host says when a template asks to delete something.
 *
 * Written from the path and the arguments, and deliberately in the host's own words rather than the
 * template's: the template is the thing being guarded against, so a dialog it could phrase is a
 * dialog it could phrase misleadingly. The same wording every time is also what makes it
 * recognisable — a person learns what WE's delete confirmation looks like, and nothing rendered
 * inside a space can imitate it.
 *
 * Fallback rather than exhaustive on purpose. A member marked `destructive` that nobody has written
 * a sentence for still gets a dialog naming the action, which is the direction to fail in: adding a
 * destructive member and forgetting this file costs a vague prompt, not a missing one.
 */
export function describeDestructive(path: string, args: unknown[]): { title: string; body: string } {
  const entity = typeof args[0] === 'string' ? args[0] : '';
  if (path === 'ops.core.deleteRecords') {
    /*
      The number is the point of this case existing: the one operation that deletes a list.

      A person about to answer "delete these?" over a rubber-band selection cannot count what is
      inside a dashed rectangle on a dense canvas, and the difference between three and thirty is
      the difference between yes and no. The count comes from the argument rather than from
      anything the template said, so it is true however the template phrased the press.
    */
    const records = (args[0] as { records?: unknown } | undefined)?.records;
    const rows = Array.isArray(records) ? (records as { entity?: string }[]) : [];
    const count = rows.length;
    /*
      Named where the set agrees on what it is, which is the ordinary case — a sweep over a canvas
      usually catches one kind of thing. "Delete 7 TaskBlocks?" tells somebody what they are about
      to lose where "Delete 7 records?" only tells them how much.
    */
    const kinds = new Set(rows.map((row) => row.entity).filter(Boolean));
    const kind = kinds.size === 1 ? [...kinds][0] : '';
    return {
      title:
        count === 1
          ? kind
            ? `Delete this ${kind}?`
            : 'Delete this record?'
          : `Delete ${count} ${kind ? `${kind}s` : 'records'}?`,
      body:
        count === 1
          ? 'It will be removed for everyone in this space. This cannot be undone.'
          : 'They will be removed for everyone in this space. This cannot be undone.',
    };
  }
  /*
    A declared operation says what it does in its own definition, and its effects are worked out
    from the steps rather than taken from the description — so the body is the host's reading of
    what it may remove, whatever the description claims.
  */
  if (path.startsWith('ops.')) {
    const described = describeOperation(path.slice('ops.'.length));
    return {
      title: described ? `${described.description.replace(/\.$/, '')}?` : 'Run this?',
      body: described ? `It ${describeEffects(described.effects)}. This cannot be undone.` : 'This cannot be undone.',
    };
  }
  switch (path) {
    case 'record.delete':
      return {
        title: entity ? `Delete this ${entity}?` : 'Delete this record?',
        body: 'It will be removed for everyone in this space. This cannot be undone.',
      };
    case 'weApp.host.leave':
      // The first argument is whether the data is kept; anything else is read as deleting it.
      return args[0] === true
        ? {
            title: 'Leave this host?',
            body: 'You leave with your whole account, on all your devices. Your data stays on the host.',
          }
        : {
            title: 'Leave this host and delete your data?',
            body: 'You leave with your whole account, on all your devices. The host destroys your data and no one can recover it.',
          };
    case 'weApp.host.removePerson':
      // Only a person who left and kept their data here can be removed, and removing them deletes it.
      return {
        title: 'Remove this person?',
        body: 'The host deletes the data they kept here, and no one can recover it.',
      };
    case 'weApp.host.revokeInvite':
      return {
        title: 'Revoke this invite?',
        body: 'No one can join with it after this. This cannot be undone.',
      };
    case 'weApp.bundles.removeBundle':
      // What stays matters as much as what goes: an app's record types hold what people made with
      // it, in spaces other people share, and removing the app must not read as removing those.
      return {
        title: 'Remove this app?',
        body: 'Its app, templates and theme go from your library. The kinds of record it added, and the sections a space was set up with, stay where they are — with everything people made with them.',
      };
    case 'shell.deleteRecordType':
      return {
        title: 'Delete this shape?',
        body: 'Records already created keep their data — only the definition goes, and nothing can be created from it afterwards.',
      };
    default:
      return {
        title: 'Delete this?',
        body: 'This cannot be undone.',
      };
  }
}
