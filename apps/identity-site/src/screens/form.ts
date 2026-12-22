import { node } from '../ui';

/**
 * The parts the create and restore pages are made of. Every string goes in through `textContent`,
 * and no markup is built from data.
 */

/** One screen: a title, and what is under it. Each call replaces what the person sees. */
export function show(root: HTMLElement, title: string, ...parts: HTMLElement[]): void {
  root.replaceChildren(node('h1', title), ...parts);
}

export function paragraph(text: string, className = ''): HTMLParagraphElement {
  return node('p', text, className);
}

/** A short verb button; `primary` is the step forward, drawn filled in the accent (`@coasys/identity-portal/style`). */
export function button(text: string, onClick: () => void, primary = false): HTMLButtonElement {
  const element = node('button', text, primary ? 'primary' : '');
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

export interface Field {
  /** The label wrapping the input. */
  label: HTMLLabelElement;
  input: HTMLInputElement | HTMLTextAreaElement;
}

/** A labelled text field that suggests nothing to the browser: no autofill, no spellcheck. */
export function field(
  text: string,
  { multiline = false, type = 'text', inputMode }: { multiline?: boolean; type?: string; inputMode?: string } = {},
): Field {
  const label = node('label', text);
  const input = multiline ? node('textarea') : node('input');
  if (input instanceof HTMLInputElement) input.type = type;
  input.autocomplete = 'off';
  input.spellcheck = false;
  if (inputMode) input.inputMode = inputMode;
  label.append(input);
  return { label, input };
}

/** Buttons side by side. */
export function row(...buttons: HTMLElement[]): HTMLDivElement {
  const element = node('div', '', 'row');
  element.append(...buttons);
  return element;
}

/** A line the person must read now: a failure, said plainly. */
export function problem(text: string): HTMLParagraphElement {
  const element = node('p', text, 'problem error');
  element.setAttribute('role', 'alert');
  return element;
}

/** Why a step failed, as words: an `Error`, or the `{code, reason}` the wasm throws. */
export const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : ((failure as { reason?: string } | null)?.reason ?? 'It did not work.');
