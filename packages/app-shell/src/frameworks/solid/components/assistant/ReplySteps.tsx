/**
 * A reply's steps, as the assistant panel draws them: folded to one line that says what they came to
 * ("4 steps · read 2, changed 9 records, made 1 view"), with a tick once the reply is done, which
 * opens to a timeline of every step, each with the icon of what it did.
 *
 * While the reply is at work, the step it is on stands under the line in the present tense ("Looking
 * at the look…") with three dots after it, still under reduced motion.
 */
import { type AgentStep, Column, Row } from '@we/components/solid';
import { tokenVar } from '@we/design-utils';
import { createSignal, For, Show } from 'solid-js';

import { stepEntry, stepLine, stepsSummary } from './stepKinds';

/** A step's icon in a small disc: the accent while it runs, quiet once done. */
function StepDisc(props: { step: AgentStep }) {
  const tone = () =>
    props.step.outcome === 'error'
      ? 'warning-text'
      : props.step.wrote && props.step.outcome === 'ok'
        ? 'success-text'
        : 'text-muted';
  return (
    <Row
      width="22px"
      height="22px"
      r="full"
      ax="center"
      ay="center"
      flexShrink="0"
      bg="surface-sunken"
      border={`1px solid ${tokenVar('color', 'border')}`}
      color={tone()}
    >
      <we-icon name={stepEntry(props.step.tool).icon} size="xs" />
    </Row>
  );
}

/** The three dots of a step under way. They pulse, except under reduced motion. */
export function WorkingDots() {
  return (
    <span class="we-assistant-dots" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

/** The dots' look, added once to the page: no design-system primitive draws them. */
const DOTS_CSS = `
.we-assistant-dots { display: inline-flex; gap: 3px; align-items: center; margin-left: 6px; }
.we-assistant-dots > span { width: 4px; height: 4px; border-radius: 50%; background: var(--we-role-text-faint); animation: we-assistant-dot 1.2s infinite ease-in-out; }
.we-assistant-dots > span:nth-child(2) { animation-delay: 0.15s; }
.we-assistant-dots > span:nth-child(3) { animation-delay: 0.3s; }
@keyframes we-assistant-dot { 0%, 80%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-2px); } }
@media (prefers-reduced-motion: reduce) { .we-assistant-dots > span { animation: none; opacity: 0.6; } }
`;
if (typeof document !== 'undefined' && !document.getElementById('we-assistant-dots')) {
  const style = document.createElement('style');
  style.id = 'we-assistant-dots';
  style.textContent = DOTS_CSS;
  document.head.appendChild(style);
}

/** The step a reply is on, in the present tense, with the dots. */
export function LiveStep(props: { step?: AgentStep; words?: string }) {
  return (
    <Row ay="center" gap="200" minWidth="0" data-testid="assistant-live-step">
      <Show when={props.step}>
        {(step) => <we-icon name={stepEntry(step().tool).icon} size="xs" color="text-muted" />}
      </Show>
      <we-text variant="footnote" color="text-muted" truncate>
        {props.step ? `${stepLine(props.step)}…` : (props.words ?? 'Thinking…')}
      </we-text>
      <WorkingDots />
    </Row>
  );
}

export function ReplySteps(props: { steps: AgentStep[]; running: boolean }) {
  const [open, setOpen] = createSignal(false);
  const done = () => props.steps.filter((s) => s.outcome !== 'running');
  return (
    <Column gap="200" data-testid="agent-steps">
      <Show when={done().length > 0}>
        <we-button
          variant="outline"
          size="xs"
          r="pill"
          alignSelf="flex-start"
          maxWidth="100%"
          aria-expanded={open()}
          data-testid="assistant-steps-line"
          onClick={() => setOpen(!open())}
        >
          <we-icon
            slot="start"
            name={props.running ? 'circle-dashed' : 'check-circle'}
            size="xs"
            color={props.running ? 'text-faint' : 'success-text'}
          />
          <we-text variant="footnote" color="text-muted" truncate minWidth="0">
            {stepsSummary(done())}
          </we-text>
          <we-icon slot="end" name={open() ? 'caret-up' : 'caret-down'} size="xs" color="text-faint" />
        </we-button>
      </Show>
      <Show when={open()}>
        <Column gap="150" pl="100" data-testid="assistant-steps-timeline">
          <For each={done()}>
            {(step) => (
              <Row ay="center" gap="250" minWidth="0">
                <StepDisc step={step} />
                <we-text variant="footnote" color={step.outcome === 'error' ? 'warning-text' : 'text-muted'}>
                  {stepLine(step)}
                  {step.summary ? ` · ${step.summary}` : ''}
                  {step.refused ? ' (refused: outside what this chat may reach)' : ''}
                </we-text>
              </Row>
            )}
          </For>
        </Column>
      </Show>
      <Show when={props.running}>
        <LiveStep step={props.steps.find((s) => s.outcome === 'running')} />
      </Show>
    </Column>
  );
}
