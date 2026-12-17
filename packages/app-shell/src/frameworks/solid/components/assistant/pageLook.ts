/**
 * The page as words, for the assistant that built it: what drew, from top to bottom, and what is
 * wrong with it.
 *
 * A model changes a layout by its tree and is told only that the tree is valid, which says nothing
 * about the page: a button with no words, text in the colour of what is behind it, a row wider than
 * its space and a page that is one line at the top are all valid. This reads the page as drawn, in
 * the order it is read, so the one that made it can check it. Words rather than a picture because the
 * models it is for are not all able to see one, and a fault named is sooner mended than one shown.
 *
 * Read from the DOM alone, through shadow roots and slots, so nothing on the page has to take part.
 */

import type { PageReading } from '../../../../shared/assistant/pageReading';

/** How narrow a phone is, for the second reading. */
const PHONE = 390;
/** The outline's length, in characters: a long page is described by its start. */
const OUTLINE_BUDGET = 5000;
/** How many of one kind of problem are named. */
const EACH = 4;

interface Item {
  what: string;
  box: DOMRect;
}

const BUTTONS = new Set(['WE-BUTTON', 'BUTTON']);
const FIELDS = new Set([
  'WE-INPUT',
  'WE-TEXTAREA',
  'WE-SELECT',
  'WE-DATE-PICKER',
  'WE-NUMBER-INPUT',
  'WE-FILE-UPLOAD',
  'WE-CHECKBOX',
  'WE-SWITCH',
  'WE-SLIDER',
  'INPUT',
  'TEXTAREA',
  'SELECT',
]);
const PICTURES = new Set(['IMG', 'WE-IMAGE', 'VIDEO']);

/** What is drawn inside an element: its shadow tree where it has one, with what its slots are given. */
function inside(el: Element): Node[] {
  if (el instanceof HTMLSlotElement) {
    const given = el.assignedNodes();
    return given.length ? given : [...el.childNodes];
  }
  return [...(el.shadowRoot ?? el).childNodes];
}

/** The element something is drawn within: the slot it is given to, or the host of its shadow tree. */
function around(el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

const SKIPPED = new Set(['STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT']);

function wordsIn(el: Element): string {
  let words = '';
  for (const node of inside(el)) {
    if (node.nodeType === Node.TEXT_NODE) words += node.textContent ?? '';
    else if (node instanceof Element && !SKIPPED.has(node.tagName)) words += ` ${wordsIn(node)}`;
  }
  return words.replace(/\s+/g, ' ').trim();
}

function has(el: Element, test: (el: Element) => boolean): boolean {
  return inside(el).some((node) => node instanceof Element && (test(node) || has(node, test)));
}

const quoted = (words: string) => `"${words.length > 90 ? `${words.slice(0, 89)}…` : words}"`;

type Rgba = [number, number, number, number];
let pen: CanvasRenderingContext2D | null | undefined;
const colours = new Map<string, Rgba | null>();

/** Any computed colour as sRGB, through a canvas: themes are written in spaces no parser here knows. */
function rgba(colour: string): Rgba | null {
  if (colours.has(colour)) return colours.get(colour)!;
  pen ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
  const read: Rgba = [r, g, b, a / 255];
  colours.set(colour, read);
  return read;
}

const over = (top: Rgba, under: Rgba): Rgba => {
  const mix = (i: 0 | 1 | 2) => top[i] * top[3] + under[i] * (1 - top[3]);
  return [mix(0), mix(1), mix(2), 1];
};

function luminance([r, g, b]: Rgba): number {
  const part = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
}

/** How far an element's words stand out from what is behind them; null over a picture or a gradient. */
function contrastOf(el: Element): number | null {
  const style = getComputedStyle(el);
  const ink = rgba(style.color);
  if (!ink) return null;
  const layers: Rgba[] = [];
  let faded = 1;
  for (let at: Element | null = el; at; at = around(at)) {
    const s = getComputedStyle(at);
    if (s.backgroundImage !== 'none' || s.backdropFilter !== 'none') return null;
    faded *= Number(s.opacity) || 0;
    const fill = rgba(s.backgroundColor);
    if (fill && fill[3] > 0) layers.push(fill);
    if (fill && fill[3] === 1) break;
  }
  if (!layers.length || layers[layers.length - 1][3] !== 1) return null;
  const behind = layers.reduceRight((under, layer) => over(layer, under));
  const words = over([ink[0], ink[1], ink[2], ink[3] * faded], behind);
  const [a, b] = [luminance(words), luminance(behind)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Whether something between `el` and `root` scrolls sideways, so being wide is how it is meant to be. */
function scrollsSideways(el: Element, root: Element): boolean {
  for (let at = around(el); at && at !== root; at = around(at))
    if (/auto|scroll/.test(getComputedStyle(at).overflowX)) return true;
  return false;
}

/** Where a link goes, as the page's own address says it; empty for anything that is not one. */
function goesTo(el: Element): string {
  const href = el instanceof HTMLAnchorElement ? el.getAttribute('href') : null;
  return href && !href.startsWith('javascript:') ? href : '';
}

/** Words measured, for the smallest and the faintest of them. */
interface Measured {
  button?: boolean;
  words: string;
  size: number;
  ratio: number | null;
}

function read(root: Element): { items: Item[]; problems: Map<string, string[]>; measured: Measured[] } {
  const frame = root.getBoundingClientRect();
  const items: Item[] = [];
  const measured: Measured[] = [];
  const problems = new Map<string, string[]>();
  const note = (problem: string, what: string) => {
    const said = problems.get(problem) ?? [];
    if (!said.includes(what)) problems.set(problem, [...said, what]);
  };

  const check = (el: Element, what: string, box: DOMRect) => {
    if (box.right > frame.right + 4 && !scrollsSideways(el, root)) note('wide', what);
  };

  const visit = (el: Element): void => {
    if (SKIPPED.has(el.tagName)) return;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const box = el.getBoundingClientRect();
    const seen = box.width > 1 && box.height > 1;
    const tag = el.tagName;

    if (BUTTONS.has(tag) && seen) {
      const words = wordsIn(el);
      const said = el.getAttribute('aria-label') || (el as { label?: string }).label || el.getAttribute('title') || '';
      const pictured = has(el, (e) => /^(WE-ICON|SVG|IMG|WE-AVATAR)$/i.test(e.tagName));
      const what = words
        ? `[button ${quoted(words)}]`
        : `[${pictured ? 'icon ' : ''}button${said ? ` ${quoted(said)}` : ''}]`;
      items.push({ what, box });
      check(el, what, box);
      if (!words && !pictured) note('blank', said ? `one called ${quoted(said)}` : 'one with no name either');
      const off = (el as { disabled?: boolean }).disabled === true;
      const face = words && !off ? deepestWords(el) : null;
      const ratio = face ? contrastOf(face) : null;
      if (face) measured.push({ button: true, words, size: parseFloat(getComputedStyle(face).fontSize), ratio });
      if (ratio !== null && ratio < 3) note('faint', `the button ${quoted(words)} (${ratio.toFixed(1)}:1)`);
      return;
    }
    if (FIELDS.has(tag) && seen) {
      const of = el as { label?: string; placeholder?: string };
      const named = of.label || of.placeholder || el.getAttribute('aria-label') || '';
      const what = `[field${named ? ` ${quoted(named)}` : ''}]`;
      items.push({ what, box });
      check(el, what, box);
      return;
    }
    if (PICTURES.has(tag) && seen) {
      const alt = el.getAttribute('alt') ?? '';
      items.push({ what: `[picture${alt ? ` ${quoted(alt)}` : ''}]`, box });
      const img = el instanceof HTMLImageElement ? el : null;
      if (img?.complete && img.naturalWidth === 0) note('broken', alt ? quoted(alt) : 'a picture with no description');
      return;
    }
    if (tag.toLowerCase() === 'svg' || tag === 'CANVAS') {
      if (box.width > 120 && box.height > 60)
        items.push({ what: `[drawing ${Math.round(box.width)}×${Math.round(box.height)}]`, box });
      return;
    }

    const link = seen ? goesTo(el) : '';
    const first = items.length;
    for (const node of inside(el)) {
      if (node instanceof Element) {
        visit(node);
        continue;
      }
      const words = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
      if (!words) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const drawn = range.getBoundingClientRect();
      if (drawn.width < 1 || drawn.height < 1) continue;
      const size = parseFloat(style.fontSize);
      const what = size >= 20 ? `# ${quoted(words)}` : quoted(words);
      items.push({ what, box: drawn });
      check(el, quoted(words), drawn);
      const ratio = contrastOf(el);
      measured.push({ words, size, ratio });
      if (ratio !== null && ratio < 3) note('faint', `${quoted(words)} (${ratio.toFixed(1)}:1)`);
      if (drawn.left - frame.left < 6 && frame.width > 300 && style.textAlign !== 'center') note('edge', quoted(words));
      if (el.scrollWidth > el.clientWidth + 2 && style.overflowX === 'hidden' && el.clientWidth > 0)
        note('cut', quoted(words));
    }
    // Said on the last thing inside it, so a card that is a link still reads as what is on it.
    if (link && items.length > first) items[items.length - 1].what += ` → ${link}`;
  };
  visit(root);
  return { items, problems, measured };
}

/** The innermost element holding an element's words, whose colour they are drawn in. */
function deepestWords(el: Element): Element | null {
  for (const node of inside(el)) {
    // Words given to a slot are drawn in the slot's colour, over what the slot is in.
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return el;
    if (node instanceof Element && !SKIPPED.has(node.tagName)) {
      const found = deepestWords(node);
      if (found) return found;
    }
  }
  return null;
}

/** Things drawn on one line, as one line, from the top down. */
function outlineOf(items: Item[], top: number): string {
  const lines: { y: number; bottom: number; items: Item[] }[] = [];
  for (const item of [...items].sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)) {
    const line = lines[lines.length - 1];
    // Side by side when they share half the height of the shorter.
    const shared = line ? Math.min(line.bottom, item.box.bottom) - item.box.top : 0;
    if (line && shared * 2 >= Math.min(line.bottom - line.y, item.box.height)) line.items.push(item);
    else lines.push({ y: item.box.top, bottom: item.box.bottom, items: [item] });
  }
  let out = '';
  for (const [index, line] of lines.entries()) {
    const row = line.items.sort((a, b) => a.box.left - b.box.left).map((i) => i.what);
    const text = `${Math.round(line.y - top)}px: ${row.join(' | ')}\n`;
    if (out.length + text.length > OUTLINE_BUDGET) return `${out}… and ${lines.length - index} more lines below.`;
    out += text;
  }
  return out.trimEnd();
}

const listed = (what: string[]) =>
  what.slice(0, EACH).join(', ') + (what.length > EACH ? ` and ${what.length - EACH} more` : '');

const SAID: Record<string, (what: string[]) => string> = {
  blank: (w) => `${w.length === 1 ? 'A button draws' : `${w.length} buttons draw`} with nothing in it: ${listed(w)}.`,
  faint: (w) => `Hard to read against what is behind it (3:1 is the least): ${listed(w)}.`,
  wide: (w) => `Wider than the page, so part of it is out of sight: ${listed(w)}.`,
  cut: (w) => `Cut off by the box it is in: ${listed(w)}.`,
  edge: (w) => `Touches the left edge of the page, which has no padding there: ${listed(w)}.`,
  broken: (w) => `A picture that did not load: ${listed(w)}.`,
};

/** The smallest and the faintest words on the page: what "hard to read" is checked against. */
function readingOf(all: Measured[]): string {
  const said = [
    readingLine(
      'words',
      all.filter((m) => !m.button),
    ),
    readingLine(
      'buttons',
      all.filter((m) => m.button),
    ),
  ];
  return said.filter(Boolean).join('\n');
}

function readingLine(what: string, measured: Measured[]): string {
  if (!measured.length) return '';
  const smallest = measured.reduce((a, b) => (b.size < a.size ? b : a));
  const against = measured.filter((m): m is Measured & { ratio: number } => m.ratio !== null);
  const faintest = against.length ? against.reduce((a, b) => (b.ratio < a.ratio ? b : a)) : null;
  return [
    `Smallest ${what}: ${Math.round(smallest.size)}px, ${quoted(smallest.words)}.`,
    faintest
      ? `Faintest ${what}: ${faintest.ratio.toFixed(1)}:1, ${quoted(faintest.words)} (4.5:1 is comfortable for small words).`
      : '',
    against.length < measured.length ? 'Any over a picture or a gradient could not be measured.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The styles that narrow the page to a phone, and the ones put back after. */
const NARROW = { width: `${PHONE}px`, maxWidth: `${PHONE}px`, flex: 'none' };
const widthOf = ({ width, maxWidth, flex }: CSSStyleDeclaration) => ({ width, maxWidth, flex });

/**
 * Read the page as a phone lays it out. Held narrow for a few frames first: a template may choose what
 * it draws by the width it is given, which is answered a frame after the width changes.
 */
export async function readOnPhone(root: HTMLElement): Promise<PageReading> {
  const before = widthOf(root.style);
  Object.assign(root.style, NARROW);
  try {
    for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    return readPage(root);
  } finally {
    Object.assign(root.style, before);
  }
}

/** Read the page drawn in `root`, at its own width and again at a phone's. */
export function readPage(root: HTMLElement): PageReading {
  const { items, problems, measured } = read(root);
  const frame = root.getBoundingClientRect();
  const said = [...problems].map(([kind, what]) => SAID[kind]?.(what) ?? '').filter(Boolean);
  if (!items.length) said.unshift('The page is empty: nothing on it draws anything.');
  else {
    const bottom = Math.max(...items.map((i) => i.box.bottom)) - frame.top;
    if (bottom < frame.height * 0.35)
      said.push(
        `Everything is in the top ${Math.round((bottom / frame.height) * 100)}% of the page and the rest is bare.`,
      );
  }

  /*
    Again at a phone's width. Layouts answer to their container, so narrowing it and measuring before
    the browser next paints reads the phone's layout without anybody seeing it.
  */
  if (frame.width > PHONE + 100) {
    const before = widthOf(root.style);
    Object.assign(root.style, NARROW);
    try {
      for (const kind of ['wide', 'cut']) {
        const what = read(root).problems.get(kind);
        if (what) said.push(`On a phone: ${SAID[kind](what)}`);
      }
    } finally {
      Object.assign(root.style, before);
    }
  }
  const reading = readingOf(measured);
  return { outline: outlineOf(items, frame.top), problems: said, ...(reading ? { reading } : {}) };
}
