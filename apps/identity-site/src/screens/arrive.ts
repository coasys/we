import { actions, button, more, paragraph, type Stage } from '../look/parts';
import type { GoOn } from './create';

export interface ArriveDeps {
  stage: Stage;
  title: string;
  text: string;
  /** Runs `/create` or `/restore` on this stage. */
  create: (goOn: GoOn, onRestore: () => void) => void;
  restore: (goOn: GoOn) => void;
  /** The last button of both, which leads back to what the person came for. */
  back: string;
}

/**
 * A phone with no ID, sent here by an app or by a computer's code: one question, two answers. Both flows run on
 * this page, so what the person came for is still here when they are done. Answers when this browser holds an ID.
 */
export const arrive = ({ stage, title, text, create, restore, back }: ArriveDeps): Promise<void> =>
  new Promise((resolve) => {
    const goOn = { text: back, go: resolve };
    stage.show(
      title,
      paragraph(text),
      actions(
        button('Create my ID', () => create(goOn, () => restore(goOn)), 'main'),
        button('I already have one', () => restore(goOn)),
      ),
      more(
        'What is a Coasys ID?',
        'One identity for all your devices. It is kept on your phone and it belongs to you, not to the app. You need an email address and a piece of paper.',
      ),
    );
  });
