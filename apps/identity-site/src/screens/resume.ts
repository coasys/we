import { actions, button, caution, linkTo, paragraph, problem, reasonOf, type Stage } from '../look/parts';
import { finishChange, shareMaster, type WordsDeps } from '../rotation';

/**
 * Before a page uses the master key: finishes a change of it that an earlier visit left open. Answers when
 * the page can go on; while the end is not known it stays on this screen, because the key that is here may
 * be the old one.
 */
export async function resumeChange(stage: Stage, deps: WordsDeps): Promise<void> {
  if (!(await deps.vault.next())) return;
  for (;;) {
    stage.wait('Finishing your key change', 'You started this earlier. This takes a moment.');
    let failure: unknown;
    try {
      const end = await finishChange(deps);
      if (end === 'done') {
        // The list is sealed again and the new key goes to the apps that keep it. Neither is needed to go on.
        const listed = await deps.record.sync().catch(() => undefined);
        const scid = (await deps.vault.load())?.scid;
        if (listed && scid) await shareMaster(deps, scid, listed);
      }
      if (end !== 'again') return;
    } catch (caught) {
      failure = caught;
    }
    if (!failure) {
      stage.show(
        'Your key change needs your words',
        paragraph('Something else changed your ID at the same moment, so your change did not land.'),
        caution('Until you finish, a lost phone can still act as you.'),
        actions(linkTo('Type my 12 words', '/restore#change', 'main')),
      );
      return new Promise(() => undefined);
    }
    await new Promise<void>((resolve) =>
      stage.show(
        'Your key change is not finished',
        problem(reasonOf(failure)),
        caution('Until it is done, a lost phone can still act as you.'),
        actions(button('Try again', () => resolve(), 'main')),
      ),
    );
  }
}
