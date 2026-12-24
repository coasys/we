import type { SchemaNode } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

/**
 * What a newcomer sees in a space whose members ask for vouches before they let anyone in
 * (`weApp.spaces.spaceGate == 'vouches'`): what the space asks, what this person holds toward it, and
 * the button that asks the members. The members answer once: let in, or refused with the reason.
 *
 * Not a host part: only WE's own gate places it, so an app that redraws the gate does not get it.
 * The words come worded from `weApp.people`; a refusal is the executor's own count
 * (`neighbourhood.requestAdmission`).
 */
const state = (value: string) => ({ $: `weApp.people.admissionState == '${value}'` });

const admitted: SchemaNode = gatePrompt({
  icon: 'seal-check',
  iconGradient: 'accent',
  title: 'You are in',
  body: { $: 'weApp.people.admissionReason' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'solid', onClick: { $invoke: 'weApp.people.continueIntoSpace' } },
      children: ['Continue'],
    },
  ],
});

const asking: SchemaNode = gatePrompt({
  icon: 'handshake',
  iconGradient: 'accent',
  title: 'This space asks for vouches',
  // `vouchText` already holds the rule, worded to the newcomer. After a refusal the executor's count
  // takes its place, so the number of vouches is said once.
  body: { $: "weApp.people.admissionState == 'refused' ? weApp.people.admissionReason : weApp.people.vouchText" },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        loading: state('sending'),
        disabled: state('sending'),
        onClick: { $invoke: 'weApp.people.requestAdmission' },
      },
      children: [{ $: "weApp.people.admissionState == 'refused' ? 'Ask again' : 'Ask to join'" }],
    },
    {
      type: '$if',
      props: {
        condition: state('sending'),
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint', textAlign: 'center', maxWidth: '400px' },
          children: ['Asking the members.'],
        },
      },
    },
  ],
});

export const spaceGateVouches: SchemaNode = {
  type: '$if',
  props: { condition: state('admitted'), then: admitted, else: asking },
};
