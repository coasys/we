/*
  The tool calls behind an agent's reply, drawn the same way wherever a reply runs: the latest one,
  and above it a count of all of them that unfolds the rest.

  Ported from the editor's AI panel (coasys/we#416 by jhweir) into a shared component, so the
  app-level chats and the editor's panel do not carry two copies of the same reading. One change on
  top of the port: a step whose call *wrote* — create, update, delete, add_link and their kin — is
  marked in orange after the fact, which is the chat's honest answer to "the AI writes straight
  away" with no confirm step.
*/
import { tokenVar } from '@we/design-utils';
import { createSignal, For, Show } from 'solid-js';

import { Column } from '../../layout/Column/Column.solid';
import { Row } from '../../layout/Row/Row.solid';
import type { AgentStep, AgentStepsProps } from './AgentSteps.types';
import { isWroteStep, stepWords } from './stepWords';

export type { AgentStep, AgentStepsProps };
export { isWroteStep, stepWords };

/**
 * A finished step's mark: how its call went, or that the reply ended before it did, all faint.
 * A done step, by far the most common, is a plain tick, so a reply that worked reads quietly; the
 * rarer outcomes are circled, which is what makes them stand out from it.
 * A stopped step is a minus rather than an x: somebody chose to stop it, so it should not read as
 * a second kind of failure beside the warning.
 * A failed step is not red: when the whole reply failed the line under the steps already says so
 * in red, and when it did not, the agent got past the failure and it is not news.
 */
const STEP_MARK: Record<Exclude<AgentStep['outcome'], 'running'>, string> = {
  ok: 'check',
  error: 'warning-circle',
  stopped: 'minus-circle',
};

/** The tint a write carries once it has happened — orange, for "this changed something". */
const WROTE_COLOR = tokenVar('color', 'warning-text');

function StepRow(props: { step: AgentStep; lit?: boolean }) {
  const wrote = () => isWroteStep(props.step);
  return (
    // A step read back wraps, so all of it can be read; the one under way keeps to its line, where it
    // stands for what the reply is doing now rather than a record of it.
    <Row ay={props.lit ? 'center' : 'start'} gap="200" minWidth="0">
      {/* One slot for every mark, so the text lines up whichever is drawn. The spinner is a
          size smaller: its ring fills its box, where a glyph leaves a margin round itself. */}
      <Row width="var(--we-size-xs)" height="var(--we-size-xs)" ax="center" ay="center" flexShrink="0">
        <Show when={props.step.outcome !== 'running'} fallback={<we-animated-icon name="spinner" size="xxs" />}>
          <we-icon
            name={STEP_MARK[props.step.outcome as keyof typeof STEP_MARK]}
            size="xs"
            color={wrote() ? WROTE_COLOR : 'text-faint'}
          />
        </Show>
      </Row>
      <we-text
        variant="footnote"
        color={wrote() ? WROTE_COLOR : 'text-faint'}
        truncate={!!props.lit}
        // Where the reply is now, lit, as the light passes along it.
        shine={!!props.lit}
      >
        {props.step.refused
          ? `${stepWords(props.step)} — refused: outside what this chat may reach`
          : props.step.error
            ? `${stepWords(props.step)}: ${props.step.error}`
            : stepWords(props.step)}
        {/* The orange mark in words: "wrote" says outright what the tint only hinted at. */}
        {wrote() ? ' · wrote' : ''}
        {props.step.target ? ` — ${props.step.target}` : ''}
        {props.step.summary ? ` · ${props.step.summary}` : ''}
      </we-text>
    </Row>
  );
}

/**
 * The tool calls behind a reply, folded to a count that unfolds them — and while these are what the
 * reply is doing now, the latest below the count, lit.
 *
 * Lit for as long as the reply is at it rather than while the call runs: a call takes a fraction of
 * a second and the thinking around it takes ten, so a light that waited on the call was almost never
 * seen. Once the reply has moved on — said something after them, or finished — they are behind it,
 * and the count alone stands for them.
 */
export function AgentSteps(props: AgentStepsProps) {
  const [open, setOpen] = createSignal(false);
  const latest = () => props.steps[props.steps.length - 1];
  // Unfolded: every step, or every one but the latest while it is shown below anyway.
  const listed = () => (props.running ? props.steps.slice(0, -1) : props.steps);
  return (
    <Column gap="100" data-testid="agent-steps">
      <Show when={!props.running || props.steps.length > 1}>
        <we-button
          variant="bare"
          size="xs"
          alignSelf="flex-start"
          aria-expanded={open()}
          onClick={() => setOpen(!open())}
        >
          <Row ay="center" gap="100">
            <we-icon name={open() ? 'caret-down' : 'caret-right'} size="xs" color="text-muted" />
            <we-text variant="footnote" color="text-muted">
              {props.steps.length === 1 ? '1 step' : `${props.steps.length} steps`}
            </we-text>
          </Row>
        </we-button>
      </Show>
      <Show when={open()}>
        <For each={listed()}>{(step) => <StepRow step={step} />}</For>
      </Show>
      <Show when={props.running && latest()}>{(step) => <StepRow step={step()} lit />}</Show>
    </Column>
  );
}
