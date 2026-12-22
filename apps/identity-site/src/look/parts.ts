import { LOGO } from './logo';
import { icon, type IconName, svg } from './svg';

/**
 * The parts every screen of this site is made of, drawn by `base.css` and `flow.css`. Every string goes in
 * as text (`textContent`, or a text node): no markup is ever built from data.
 */
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

/** A piece of a sentence: plain text, or an element such as `bold('…')`. */
export type Piece = string | HTMLElement;

export const bold = (text: string): HTMLElement => node('b', text);

function filled<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, pieces: Piece[]) {
  const element = node(tag, '', className);
  element.append(...pieces);
  return element;
}

export const paragraph = (...pieces: Piece[]): HTMLParagraphElement => filled('p', '', pieces);
export const quiet = (...pieces: Piece[]): HTMLParagraphElement => filled('p', 'muted', pieces);
/** What a step is good for, or why it is asked: beside the main text, with a line in the accent. */
export const why = (...pieces: Piece[]): HTMLParagraphElement => filled('p', 'why', pieces);
/** A thing the person must weigh before they go on. */
export const caution = (...pieces: Piece[]): HTMLParagraphElement => filled('p', 'why warn', pieces);

/** What the page waits for, read out when it changes. */
export function status(text: string): HTMLParagraphElement {
  const element = node('p', text, 'muted status-line');
  element.setAttribute('role', 'status');
  return element;
}

/** A line the person must read now: a failure, said plainly. */
export function problem(text: string): HTMLParagraphElement {
  const element = node('p', text, 'problem');
  element.setAttribute('role', 'alert');
  return element;
}

/** How a button looks: the step forward, one that takes something away, or a quiet one (`txt away` takes something away). */
export type ButtonKind = 'main' | 'danger' | 'txt' | 'txt away' | 'plain';
const classOf = (kind: ButtonKind): string =>
  kind.startsWith('txt') ? kind : kind === 'plain' ? 'btn' : `btn ${kind}`;

/** A button. While the work it started runs, it cannot be pressed again. */
export function button(text: string, onClick: () => unknown, kind: ButtonKind = 'plain'): HTMLButtonElement {
  const element = node('button', text, classOf(kind));
  element.type = 'button';
  element.addEventListener('click', () => void busy(element, onClick()));
  return element;
}

async function busy(element: HTMLButtonElement, work: unknown): Promise<void> {
  if (!(work instanceof Promise)) return;
  element.disabled = true;
  try {
    await work;
  } finally {
    element.disabled = false;
  }
}

/** A link to another page of this site, shown as a button. */
export function linkTo(text: string, path: string, kind: ButtonKind = 'plain'): HTMLAnchorElement {
  const element = node('a', text, classOf(kind));
  element.href = path;
  return element;
}

/** The buttons of a screen, one under the other. */
export const actions = (...buttons: HTMLElement[]): HTMLElement => filled('div', 'acts', buttons);

export interface Field {
  /** The label wrapping the input. */
  label: HTMLLabelElement;
  input: HTMLInputElement | HTMLTextAreaElement;
}

/** A labelled text field that suggests nothing to the browser unless `autocomplete` names it. */
export function field(
  text: string,
  options: {
    multiline?: boolean;
    type?: string;
    inputMode?: string;
    autocomplete?: string;
    code?: boolean;
    value?: string;
  } = {},
): Field {
  const label = node('label', text, 'field');
  const input = options.multiline ? node('textarea') : node('input');
  if (input instanceof HTMLInputElement) input.type = options.type ?? 'text';
  input.setAttribute('autocomplete', options.autocomplete ?? 'off');
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;
  if (options.inputMode) input.inputMode = options.inputMode;
  if (options.code) input.className = 'code';
  if (options.value) input.value = options.value;
  label.append(input);
  return { label, input };
}

/** Fields with one step forward, which the Enter key takes too. */
export function form(submit: string, onSubmit: () => unknown, ...parts: HTMLElement[]): HTMLFormElement {
  const element = node('form');
  element.noValidate = true;
  const go = node('button', submit, 'btn main');
  go.type = 'submit';
  element.append(...parts, actions(go));
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!go.disabled) void busy(go, onSubmit());
  });
  return element;
}

/** An icon beside a text. */
export function picture(name: IconName, size = 26): SVGSVGElement {
  const element = svg('svg', { width: size, height: size, viewBox: '-12 -12 24 24', 'aria-hidden': 'true' });
  element.append(icon(name, 24));
  return element;
}

export interface Item {
  icon: IconName;
  title: string;
  details?: string[];
  /** A key that counts as the person: its icon is green. */
  counts?: boolean;
  /** Goes somewhere: the whole line is the button. */
  onOpen?: () => unknown;
}

/** Lines with an icon. A name in one is somebody else's text. */
export function items(...lines: Item[]): HTMLUListElement {
  const list = node('ul', '', 'list');
  for (const { icon: name, title, details = [], counts, onOpen } of lines) {
    const line = onOpen ? node('button', '', 'item') : node('div', '', 'item');
    if (line instanceof HTMLButtonElement) {
      line.type = 'button';
      line.addEventListener('click', () => void onOpen?.());
    }
    const text = node('span');
    text.append(node('strong', title), ...details.filter(Boolean).map((detail) => node('small', detail)));
    if (counts) line.classList.add('counts-as-you');
    line.append(picture(name), text);
    if (onOpen) line.append(picture('next', 22));
    const item = node('li');
    item.append(line);
    list.append(item);
  }
  return list;
}

export interface Choice {
  value: string;
  title: string;
  details?: string[];
  chosen?: boolean;
}

/** One of several (`radio`), or any of them (`checkbox`), each with what it is under its name. */
export function choices(
  type: 'radio' | 'checkbox',
  label: string,
  options: Choice[],
): { element: HTMLElement; chosen: () => string[] } {
  const element = node('div', '', 'choices');
  element.setAttribute('role', type === 'radio' ? 'radiogroup' : 'group');
  element.setAttribute('aria-label', label);
  const inputs = options.map(({ value, title, details = [], chosen }) => {
    const line = node('label');
    const input = node('input');
    Object.assign(input, { type, name: 'choice', value, checked: chosen ?? false });
    const text = node('span');
    text.append(node('strong', title), ...details.filter(Boolean).map((detail) => node('small', detail)));
    line.append(input, text);
    element.append(line);
    return input;
  });
  return { element, chosen: () => inputs.filter((input) => input.checked).map((input) => input.value) };
}

/** How far a person is in a flow of `of` steps. */
export function step(at: number, of: number, name: string): HTMLElement {
  const element = node('div', '', 'step');
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', `Step ${at} of ${of}: ${name}`);
  element.append(node('span', `${at} of ${of}`));
  for (let i = 1; i <= of; i++) element.append(node('i', '', i <= at ? 'on' : ''));
  return element;
}

/** The app that sent the person here: the name this site's list gives it, and the origin the browser reported. */
export function appCard(name: string, origin: string): HTMLElement {
  const card = node('div', '', 'from');
  const mark = node('span', '', 'mark');
  mark.append(
    svg('svg', { viewBox: '0 0 61 60', 'aria-hidden': 'true' }, svg('path', { d: LOGO, fill: 'currentColor' })),
  );
  const text = node('div');
  text.append(node('b', name), node('small', origin));
  card.append(mark, text);
  return card;
}

/** A longer answer that a person can open. */
export function more(question: string, ...pieces: Piece[]): HTMLDetailsElement {
  const element = node('details');
  element.append(node('summary', question), paragraph(...pieces));
  return element;
}

/** An identity's id in groups of four, for a person who compares two screens. */
export const idGroups = (scid: string): string => scid.replace(/(.{4})(?=.)/g, '$1 ');
/** An identity's id, whole. */
export const identity = (scid: string): HTMLElement => node('p', idGroups(scid), 'identity');

/** Text beside a large picture (a QR code) on a wide screen, above it on a narrow one. */
export function beside(image: HTMLElement, ...text: HTMLElement[]): HTMLElement {
  const element = node('div', '', 'beside');
  element.append(filled('div', '', text), image);
  return element;
}

/** Why a step failed, as words: an `Error`, or the `{code, reason}` the wasm throws. */
export const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : ((failure as { reason?: string } | null)?.reason ?? 'It did not work.');

/** The one place of a page where its screens show. */
export class Stage {
  /** Stays above every screen: the app that asked. */
  above?: HTMLElement;
  private shown = false;

  constructor(readonly root: HTMLElement) {}

  /**
   * One screen: a title, and what is under it. Each call replaces what the person sees. The title takes the
   * focus, so that a screen reader reads the new screen and Tab starts at its top; not on a page's first
   * screen, which the browser reads by itself.
   */
  show(title: string, ...parts: HTMLElement[]): void {
    const heading = node('h1', title);
    heading.tabIndex = -1;
    const before = parts[0]?.classList.contains('step') ? parts.splice(0, 1) : [];
    this.root.replaceChildren(...(this.above ? [this.above] : []), ...before, heading, ...parts);
    const wide = parts.some((part) => part.matches('.beside, .columns'));
    this.root.classList.toggle('wide', wide);
    document.title = `${title} · Coasys ID`;
    if (this.shown) {
      heading.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    this.shown = true;
  }

  /** A screen for a wait that the person can do nothing about. */
  wait(title: string, text = 'This takes a moment.'): void {
    this.show(title, status(text));
  }

  /** The stage of this page. */
  static ofPage(): Stage {
    const root = document.getElementById('app');
    if (!root) throw new Error('the page has no #app');
    return new Stage(root);
  }
}
