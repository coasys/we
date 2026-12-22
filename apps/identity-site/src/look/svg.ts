/** What a drawing is made of. Colours are the `--*` variables of `tokens.css`, so a drawing follows the light or dark setting by itself. */
export type SvgChild = SVGElement | string | false | undefined;

/** One SVG element, made by DOM calls (the site's policy forbids markup from a string). */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | undefined> = {},
  ...children: SvgChild[]
): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined) element.setAttribute(name, String(value));
  }
  element.append(...children.filter((child): child is SVGElement | string => Boolean(child)));
  return element;
}

const ICONS = {
  phone: [
    'M9.6 2.5h4.8A2.6 2.6 0 0 1 17 5.1v13.8a2.6 2.6 0 0 1-2.6 2.6H9.6A2.6 2.6 0 0 1 7 18.9V5.1a2.6 2.6 0 0 1 2.6-2.6z',
    'M11 18.4h2',
  ],
  laptop: [
    'M6.1 5h11.8a1.6 1.6 0 0 1 1.6 1.6v7.3a1.6 1.6 0 0 1-1.6 1.6H6.1a1.6 1.6 0 0 1-1.6-1.6V6.6A1.6 1.6 0 0 1 6.1 5z',
    'M2.5 19h19',
  ],
  server: [
    'M5.6 4h12.8A1.6 1.6 0 0 1 20 5.6v3.8a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 9.4V5.6A1.6 1.6 0 0 1 5.6 4z',
    'M5.6 13h12.8a1.6 1.6 0 0 1 1.6 1.6v3.8a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 18.4v-3.8A1.6 1.6 0 0 1 5.6 13z',
    'M7.5 7.5h.01M7.5 16.5h.01',
  ],
  person: ['M12 4.5a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4z', 'M4.8 20c.6-4 3.5-6.2 7.2-6.2s6.6 2.2 7.2 6.2'],
  paper: [
    'M6.6 3h7.6L18.5 7.3v12.1A1.6 1.6 0 0 1 16.9 21H6.6A1.6 1.6 0 0 1 5 19.4V4.6A1.6 1.6 0 0 1 6.6 3z',
    'M8.5 11h6.5M8.5 15h6.5',
  ],
  save: ['M12 3.5v11.2', 'M7.4 10.4 12 15l4.6-4.6', 'M4.5 20h15'],
  next: ['M9 5.5 15.5 12 9 18.5'],
  turn: ['M19.5 12a7.5 7.5 0 1 1-2.3-5.4', 'M19.8 3.2v4.2h-4.2'],
};

export type IconName = keyof typeof ICONS;

/** An icon of `size` around 0,0. */
export function icon(name: IconName, size: number, stroke = 'currentColor', width = 1.9): SVGGElement {
  return svg(
    'g',
    {
      transform: `translate(${-size / 2} ${-size / 2}) scale(${size / 24})`,
      fill: 'none',
      stroke,
      'stroke-width': width,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    ...ICONS[name].map((d) => svg('path', { d })),
  );
}
