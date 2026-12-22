import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

/** The variables of a scheme that are plain colours, from the two files that set them; light changes only some. */
const read = (file: string) => readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
const colours = (css: string) =>
  Object.fromEntries([...css.matchAll(/--([\w-]+): (#[\da-f]{3,6});/g)].map((m) => [m[1]!, m[2]!]));
const [dark, light] = ['look/tokens.css', 'site/site.css']
  .map((file) => read(file).split('@media (prefers-color-scheme: light)'))
  .reduce(
    ([d, l], [a, b]) => [
      { ...d, ...colours(a!) },
      { ...l, ...colours(b!.split('\n}\n')[0]!) },
    ],
    [{}, {}] as Record<string, string>[],
  ) as [Record<string, string>, Record<string, string>];
const schemes = { dark: { 'accent-ink': dark.accent!, ...dark }, light: { ...dark, ...light } };

const luminance = (hex: string) => {
  const full = hex.length === 4 ? hex.replace(/[\da-f]/g, '$&$&') : hex;
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(full.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

/** Text needs 4.5 to 1; a drawing or a line that says something needs 3 to 1. */
const needs: [least: number, front: string[], behind: string[]][] = [
  [4.5, ['text', 'muted', 'accent-ink', 'danger'], ['page', 'surface', 'deep']],
  [4.5, ['loss'], ['page', 'deep', 'ember']],
  [4.5, ['on-accent'], ['accent', 'accent-hover', 'you']],
  [4.5, ['on-key'], ['k1', 'k2', 'k3', 'k4', 'k5']],
  [4.5, ['ink', 'paper-loss', 'paper-you'], ['paper']],
  [3, ['k1', 'k2', 'k3', 'k4', 'k5', 'edge', 'off'], ['page', 'deep', 'screen']],
  [3, ['border', 'key-off'], ['page', 'surface']],
];

test.each(Object.entries(schemes))('the %s colours have the contrast they need', (_, scheme) => {
  const low = needs.flatMap(([least, front, behind]) =>
    front.flatMap((f) =>
      behind
        .map((b) => ({ pair: `${f} on ${b}`, is: contrast(scheme[f as 'accent-ink']!, scheme[b as 'accent-ink']!) }))
        .filter(({ is }) => !(is >= least))
        .map(({ pair, is }) => `${pair}: ${is.toFixed(2)}, needs ${least}`),
    ),
  );
  expect(low).toEqual([]);
});

test('on a light page the lines of the keys show inside you', () => {
  for (const key of ['k1', 'k2', 'k3', 'k4', 'k5']) expect(contrast(light[key]!, light.you!), key).toBeGreaterThan(3);
});
