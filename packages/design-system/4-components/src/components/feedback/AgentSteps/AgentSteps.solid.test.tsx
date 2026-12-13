/**
 * What a reply's steps say about a call that wrote: the word "wrote", not only the tint — a
 * disclosure that says out loud whether it is open, and the latest step always in view.
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { AgentSteps } from './AgentSteps.solid';
import type { AgentStep } from './AgentSteps.types';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

function mount(steps: AgentStep[], running = false) {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <AgentSteps steps={steps} running={running} />, host);
  return host;
}

describe('a step that wrote', () => {
  it('says "wrote" in words beside its mark — a read step does not', () => {
    mount(
      [
        { tool: 'instance_create', outcome: 'ok', wrote: true },
        { tool: 'describe_perspective', outcome: 'ok' },
      ],
      false,
    );
    // The earlier steps are folded under the count — unfold as a reader would.
    (host!.querySelector('we-button') as HTMLElement).click();
    expect(host!.textContent).toContain('wrote');
    const rows = host!.querySelectorAll('we-text');
    const wroteRow = [...rows].find((el) => el.textContent?.includes('wrote'))!;
    expect(wroteRow.textContent).toContain('Created a record');
    // The read step beside it says nothing of the kind.
    const readRow = [...rows].find((el) => el.textContent?.includes('Looked at'))!;
    expect(readRow.textContent).not.toContain('wrote');
  });
});

describe('the steps disclosure', () => {
  it('answers aria-expanded, matching what the caret says', () => {
    mount(
      [
        { tool: 'instance_query', outcome: 'ok' },
        { tool: 'instance_query', outcome: 'ok' },
      ],
      false,
    );
    const toggle = host!.querySelector('we-button') as HTMLElement;
    // Folded: closed until asked for.
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the one step a running reply has taken, with no count to unfold', () => {
    mount([{ tool: 'instance_query', outcome: 'running' }], true);
    expect(host!.querySelector('we-button')).toBeNull();
    expect(host!.querySelectorAll('we-text')).toHaveLength(1);
  });

  it('folds steps the reply has moved on from to their count, even one', () => {
    mount([{ tool: 'instance_query', outcome: 'ok' }], false);
    const texts = [...host!.querySelectorAll('we-text')];
    expect(texts.map((t) => t.textContent)).toEqual(['1 step']);
  });
});

describe('a running reply', () => {
  it('keeps the earlier steps folded under a count, and the latest in view, lit', () => {
    mount(
      [
        { tool: 'instance_query', outcome: 'ok' },
        { tool: 'describe_perspective', outcome: 'ok' },
        { tool: 'instance_create', outcome: 'running' },
      ],
      true,
    );
    const texts = [...host!.querySelectorAll('we-text')];
    expect(texts[0]!.textContent).toBe('3 steps');
    // The count, then only the step that is running.
    expect(texts).toHaveLength(2);
    expect(texts[1]!.hasAttribute('shine') || (texts[1] as unknown as { shine?: boolean }).shine).toBeTruthy();
  });

  // A call takes a fraction of a second and the thinking after it ten: the light stays on the latest.
  it('keeps the latest lit while the reply thinks after it', () => {
    mount(
      [
        { tool: 'instance_query', outcome: 'ok' },
        { tool: 'instance_create', outcome: 'ok' },
      ],
      true,
    );
    const lit = [...host!.querySelectorAll('we-text')].filter((t) => (t as unknown as { shine?: boolean }).shine);
    expect(lit.map((t) => t.textContent)).toHaveLength(1);
    expect(lit[0]!.textContent).toContain('Created a record');
  });

  // A step's words can run long — an error, a refusal — and read back they are worth all of it.
  it('keeps the latest step to its line, and lets the unfolded ones wrap', () => {
    mount(
      [
        { tool: 'instance_query', outcome: 'error', error: 'the space is not reachable just now' },
        { tool: 'instance_create', outcome: 'running' },
      ],
      true,
    );
    (host!.querySelector('we-button') as HTMLElement).click();
    const truncated = (t: Element) => (t as unknown as { truncate?: boolean }).truncate === true;
    const [, earlier, latest] = [...host!.querySelectorAll('we-text')];
    expect(earlier!.textContent).toContain('not reachable');
    expect(truncated(earlier!)).toBe(false);
    expect(truncated(latest!)).toBe(true);
  });
});
