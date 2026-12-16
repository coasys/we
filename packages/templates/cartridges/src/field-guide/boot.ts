import type { SchemaNode } from '@we/schema-shared';
import { signInSteps } from '@we/template-kit';

/**
 * The field guide's sign-in screen, at the steps depth: the host describes each step of signing in
 * (`session.signIn`) and this draws it as a page of the guide — a notebook card on moss — rather than
 * placing WE's form. Nothing here knows how the host signs in: a password, a passkey or a provider
 * arrive as fields and actions in the same shape, and the password is the host's own field, placed
 * where the step asks for it. See `docs/spec/host-contracts/session.md`.
 */
export const fieldGuideBootScreen: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "session.signInStep != 'ready'" },
    exitTransition: { type: 'fade', duration: 300, easing: 'ease-out' },
    then: {
      type: 'Column',
      props: {
        width: '100%',
        height: '100%',
        ax: 'center',
        ay: 'center',
        bg: 'page',
        position: 'absolute',
        zIndex: 9999,
      },
      children: [
        {
          type: 'Column',
          props: {
            bg: 'surface',
            p: '600',
            r: 'surface',
            shadow: 'md',
            width: '100%',
            maxWidth: '26rem',
            ax: 'center',
          },
          children: [
            signInSteps({
              header: {
                type: 'Row',
                props: { gap: '200', ay: 'center' },
                children: [
                  { type: 'we-icon', props: { name: 'leaf', size: 'md', color: 'accent-text' } },
                  { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: ['Field Guide'] },
                ],
              },
            }),
          ],
        },
      ],
    },
  },
};
