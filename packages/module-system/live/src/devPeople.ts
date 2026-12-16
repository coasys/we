/**
 * Mock people, for seeing presence without other people: their faces on sidebar rows and on canvas
 * cards, and their pointers moving over a canvas.
 *
 * Development only and purely local, like `devCursors.ts`: nothing here publishes, and the store
 * gates it on the same build flag and the Test people switch. They are added from Settings →
 * Developer and live in memory, so a reload is the way out as well as the Remove button.
 *
 * This file is the pure part: who they are, where they stand, how a pointer wanders. The store owns the
 * timer and the signals.
 */
import type { LiveAnchor } from '@we/module-shared';

/** More than this is a stray press rather than a test. */
export const MOCK_PEOPLE_MAX = 8;

/** How many one press adds. */
export const MOCK_PEOPLE_STEP = 4;

const NAMES = [
  'Ada Lin',
  'Ben Okafor',
  'Chiara Rossi',
  'Dev Patel',
  'Elif Aydin',
  'Femi Bello',
  'Gus Holm',
  'Hana Sato',
];

/** What a mock person is: a did that no real agent has, and a name. No picture, so the initials show. */
export interface MockPerson {
  did: string;
  name: string;
}

export function mockPerson(index: number): MockPerson {
  return { did: `did:mock:person-${index}`, name: NAMES[index % NAMES.length] };
}

/** A small deterministic number generator, so two runs of the same step agree and a test can pin it. */
export function seeded(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

/** Rows to stand on when the page has none to ask — the ones every space has. */
const FALLBACK_ROWS = ['knowledge|root', 'group|feed'];

/**
 * The values of the sidebar rows that exist, folded ones included: a tree keeps a closed row's children
 * in the page. Headings carry no value. `root` is where to look; the document in a browser.
 */
export function sidebarRows(
  root: ParentNode | undefined = typeof document === 'undefined' ? undefined : document,
): string[] {
  if (!root) return FALLBACK_ROWS;
  const values = new Set<string>();
  for (const el of root.querySelectorAll('we-tree-item')) {
    const row = el as HTMLElement & { value?: string; heading?: boolean };
    if (!row.heading && typeof row.value === 'string' && row.value) values.add(row.value);
  }
  return values.size ? [...values] : FALLBACK_ROWS;
}

/** The row person `index` stands on at `step`: different per person, and changing as the step does. */
export function pickRow(rows: string[], index: number, step: number): string {
  if (!rows.length) return '';
  return rows[Math.floor(seeded(index * 977 + step * 31 + 1)() * rows.length)];
}

/** A pointer: where it is, and the point it is heading for. World units. */
export interface MockPointer {
  x: number;
  y: number;
  toX: number;
  toY: number;
}

/** A world rectangle, as the view frame gives the visible one. */
export interface WorldRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A new heading inside the middle of the region, so a pointer is never parked against an edge. */
export function newHeading(pointer: MockPointer, region: WorldRegion, random: () => number): MockPointer {
  return {
    ...pointer,
    toX: region.x + region.width * (0.15 + random() * 0.7),
    toY: region.y + region.height * (0.15 + random() * 0.7),
  };
}

/** How much of the way to the heading one step covers: slow and smooth, and slower as it arrives. */
const EASE = 0.12;

/** One step toward the heading. Pure. */
export function stepPointer(pointer: MockPointer): MockPointer {
  return {
    ...pointer,
    x: pointer.x + (pointer.toX - pointer.x) * EASE,
    y: pointer.y + (pointer.toY - pointer.y) * EASE,
  };
}

/** Whether the pointer is near enough its heading to pick another. */
export function arrived(pointer: MockPointer): boolean {
  return Math.hypot(pointer.toX - pointer.x, pointer.toY - pointer.y) < 12;
}

/** A pointer as an anchor on a canvas surface. */
export function pointerAnchor(surface: string, pointer: MockPointer): LiveAnchor {
  return { surface, kind: 'world', x: pointer.x, y: pointer.y };
}
