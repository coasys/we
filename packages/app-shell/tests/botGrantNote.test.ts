/**
 * Settings → Bots says, where a bot's grant is edited, what other apps can do to it.
 *
 * Pausing a bot or narrowing its grant does not open the identity window: any app the person let
 * manage their identity may do it, as the backend that runs the bot allows. The page has to say so,
 * or the person reads the grant as theirs alone to change. Widening, resuming and removing are
 * refused to an app, and the page says what they need.
 */
import * as shell from '@we/template-shell';
import { describe, expect, it } from 'vitest';

type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] };

/** The first node anywhere under `value` that `match` accepts. */
function find(value: unknown, match: (node: Node) => boolean, seen = new Set<unknown>()): Node | undefined {
  if (!value || typeof value !== 'object' || seen.has(value)) return undefined;
  seen.add(value);
  if (!Array.isArray(value) && match(value as Node)) return value as Node;
  for (const child of Object.values(value)) {
    const hit = find(child, match, seen);
    if (hit) return hit;
  }
  return undefined;
}

const isText = (text: string) => (n: Node) => n.type === 'we-text' && n.children?.[0] === text;

describe('the bot grant editor', () => {
  it('says what apps allowed to manage the identity can do without asking, and what they cannot', () => {
    const editor = find(
      shell,
      (n) => n.type === 'Column' && !!n.children?.some((c) => isText('Permissions')(c as Node)),
    );
    expect(editor, 'the grant editor').toBeDefined();
    const note = editor!.children![1] as Node;
    expect(note.type).toBe('we-text');
    expect(note.props).toMatchObject({ variant: 'footnote', color: 'text-muted' });
    expect(note.children).toEqual([
      "Any app you've allowed to manage your identity can pause this bot or take permissions away without asking you. Giving it more, resuming it or removing it needs your own sign-in on the computer that runs it.",
    ]);
  });
});
