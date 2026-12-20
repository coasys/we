/**
 * What a design's page draws, as a first draft of a theme's tokens.
 *
 * `sample()` runs in the page and reads every visible element's computed style; `pickTokens()` turns
 * those readings into WE's variables by what each value is used for — the fill that covers the most
 * of the page is `page`, the colour most words are set in is `text`, a button's fill is the accent.
 * It is a measurement, not a judgement: a design that sets its body copy in its accent colour gets a
 * draft that says so, and the report beside it lists what was counted so a person can correct it.
 */

/** Runs in the page: what is drawn, element by element. Serialisable: it is sent as source. */
export function sample() {
  const visible = (el, cs, box) =>
    box.width > 0 && box.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
  const clear = (c) => !c || c === 'transparent' || /^rgba\([^)]*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);
  const out = {
    fills: [],
    words: [],
    borders: [],
    controls: [],
    fields: [],
    shadows: [],
    headings: [],
    code: [],
    gaps: [],
    insets: [],
  };
  const px = (v) => Math.round(parseFloat(v) || 0);
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (!visible(el, cs, box)) continue;
    const radius = cs.borderTopLeftRadius;
    const bordered = ['Top', 'Right', 'Bottom', 'Left'].some(
      (s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none',
    );
    if (!clear(cs.backgroundColor))
      out.fills.push({ colour: cs.backgroundColor, area: box.width * box.height, radius, bordered });
    const own = [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join('');
    // What the words are drawn on: the nearest box with a fill of its own, else the page.
    let ground = null;
    for (let at = el; at && at !== document.documentElement; at = at.parentElement) {
      const fill = getComputedStyle(at).backgroundColor;
      if (!clear(fill)) {
        ground = fill;
        break;
      }
    }
    if (own)
      out.words.push({
        colour: cs.color,
        ground,
        chars: own.length,
        family: cs.fontFamily,
        size: cs.fontSize,
        weight: cs.fontWeight,
      });
    if (bordered) {
      const side = ['Top', 'Right', 'Bottom', 'Left'].find((s) => parseFloat(cs[`border${s}Width`]) > 0);
      out.borders.push({
        colour: cs[`border${side}Color`],
        width: cs[`border${side}Width`],
        control: el.matches('button, [role=button], input, textarea, select'),
      });
    }
    if (el.matches('button, [role=button], input[type=submit], input[type=button]'))
      out.controls.push({
        fill: clear(cs.backgroundColor) ? null : cs.backgroundColor,
        text: cs.color,
        radius,
        height: box.height,
      });
    if (
      el.matches('input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), textarea, select')
    )
      out.fields.push({
        radius,
        border: bordered ? cs.borderTopColor : null,
        fill: clear(cs.backgroundColor) ? null : cs.backgroundColor,
      });
    /*
      Room between things, by what it separates: a row's or a column's gap, and whether its children
      are lines of words alone or an icon beside words. Named into families in pickTokens.
    */
    const kids = [...el.children].filter((k) => k.getBoundingClientRect().width > 0);
    if (/flex|grid/.test(cs.display) && kids.length > 1) {
      const across = cs.display.includes('flex')
        ? !cs.flexDirection.startsWith('column')
        : cs.gridTemplateColumns.split(' ').length > 1;
      const gap = px(across ? cs.columnGap : cs.rowGap);
      if (gap > 0)
        out.gaps.push({
          across,
          gap,
          lines: !across && kids.every((k) => k.children.length === 0 && k.textContent.trim() !== ''),
          icon: across && kids.length <= 3 && kids.some((k) => k.matches('svg, img, i, [class*=icon]')),
        });
    }
    // Insets, by what is inset: a row of a list, a bar along an edge, the page's sides, a filled box.
    const inset = { x: px(cs.paddingLeft), y: px(cs.paddingTop), even: cs.paddingLeft === cs.paddingRight };
    if (inset.x || inset.y) {
      const kind = el.matches('li, [role=listitem], [role=menuitem], [role=option], [role=row], nav a, td, th')
        ? 'item'
        : el.matches('header, footer, [role=toolbar], [role=banner]')
          ? 'bar'
          : el.matches('main, [role=main]')
            ? 'gutter'
            : !clear(cs.backgroundColor) && (parseFloat(radius) > 0 || bordered)
              ? 'box'
              : null;
      if (kind) out.insets.push({ kind, ...inset, fill: clear(cs.backgroundColor) ? null : cs.backgroundColor });
    }
    if (cs.boxShadow && cs.boxShadow !== 'none') out.shadows.push(cs.boxShadow);
    if (/^H[1-3]$/.test(el.tagName)) out.headings.push(cs.fontFamily);
    if (el.matches('code, pre, kbd, samp')) out.code.push(cs.fontFamily);
  }
  const root = getComputedStyle(document.body);
  out.body = {
    fill: clear(root.backgroundColor)
      ? getComputedStyle(document.documentElement).backgroundColor
      : root.backgroundColor,
    family: root.fontFamily,
    size: root.fontSize,
  };
  return out;
}

/** Counts, largest first. */
function tally(entries) {
  const counts = new Map();
  for (const [key, weight] of entries) if (key) counts.set(key, (counts.get(key) ?? 0) + weight);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** A colour's lightness 0–1 and whether it has a hue, from the forms computed style gives. */
export function describeColour(colour) {
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(colour);
  if (rgb) {
    const [r, g, b] = rgb.slice(1, 4).map((v) => Number(v) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return { lightness: 0.2126 * r + 0.7152 * g + 0.0722 * b, hued: max - min > 0.12 };
  }
  const ok = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)/.exec(colour);
  if (ok) return { lightness: Number(ok[1]) / (ok[2] ? 100 : 1), hued: Number(ok[3]) > 0.04 };
  return { lightness: 0.5, hued: false };
}

/** The readings as WE variables, and a report of what was counted. */
export function pickTokens(s) {
  const tokens = {};
  const report = [];
  const fills = tally(s.fills.map((f) => [f.colour, f.area]));
  const page = s.body.fill && !/0\)$/.test(s.body.fill) ? s.body.fill : fills[0]?.[0];
  if (page) tokens['--we-role-page'] = page;
  const surface = tally(
    s.fills.filter((f) => f.colour !== page && (parseFloat(f.radius) > 0 || f.bordered)).map((f) => [f.colour, f.area]),
  )[0]?.[0];
  if (surface) tokens['--we-role-surface'] = surface;

  /*
    Text roles are the neutral colours of words on the page or a surface, ranked by how far each
    stands from the page: the strongest is `text`, then muted, then faint. Ranked by how much of each
    there is, a page whose lead paragraph outweighs its headline came out with the two swapped. Words
    on another fill (a dark sidebar, a solid button) are reported rather than taken, since they are
    some other role's text.
  */
  const grounds = new Set([page, surface, undefined, null]);
  const onPage = s.words.filter((w) => grounds.has(w.ground ?? undefined) || w.ground === s.body.fill);
  const total = onPage.reduce((n, w) => n + w.chars, 0);
  const pageLightness = describeColour(page ?? 'rgb(255, 255, 255)').lightness;
  const neutrals = tally(onPage.filter((w) => !describeColour(w.colour).hued).map((w) => [w.colour, w.chars]))
    .filter(([, n]) => n >= total * 0.02)
    .map(([c]) => c)
    .sort(
      (a, b) =>
        Math.abs(describeColour(b).lightness - pageLightness) - Math.abs(describeColour(a).lightness - pageLightness),
    );
  const [text, muted, faint] = neutrals;
  if (text) tokens['--we-role-text'] = text;
  if (muted) tokens['--we-role-text-muted'] = muted;
  if (faint) tokens['--we-role-text-faint'] = faint;
  const elsewhere = tally(
    s.words.filter((w) => !onPage.includes(w)).map((w) => [`${w.colour} on ${w.ground}`, w.chars]),
  );
  if (elsewhere.length)
    report.push(
      `text on other fills (not taken): ${elsewhere
        .slice(0, 5)
        .map(([k, n]) => `${k} (${n})`)
        .join(', ')}`,
    );

  // A hued button's fill, else (a design with no coloured button) its most-used hued fill or text.
  const accent =
    tally(s.controls.filter((c) => c.fill && describeColour(c.fill).hued).map((c) => [c.fill, 1]))[0]?.[0] ??
    tally(
      s.fills
        .filter((f) => describeColour(f.colour).hued && describeColour(f.colour).lightness < 0.75)
        .map((f) => [f.colour, f.area]),
    )[0]?.[0] ??
    tally(s.words.filter((w) => describeColour(w.colour).hued).map((w) => [w.colour, w.chars]))[0]?.[0];
  if (accent) {
    tokens['--we-role-accent'] = accent;
    const on =
      tally(s.controls.filter((c) => c.fill === accent).map((c) => [c.text, 1]))[0]?.[0] ??
      tally(s.words.filter((w) => w.ground === accent).map((w) => [w.colour, w.chars]))[0]?.[0];
    if (on) tokens['--we-role-on-accent'] = on;
  }
  // A control's outline is the control's own; the border role is what rules and cards draw.
  const rules = s.borders.filter((b) => !b.control);
  const border = tally((rules.length ? rules : s.borders).map((b) => [b.colour, 1]))[0]?.[0];
  if (border) tokens['--we-role-border'] = border;
  const borderWidth = tally(s.borders.map((b) => [b.width, 1]))[0]?.[0];
  if (borderWidth && borderWidth !== '1px') tokens['--we-theme-border-width'] = borderWidth;
  const fieldBorder = tally(s.fields.map((f) => [f.border, 1]))[0]?.[0];
  if (fieldBorder && fieldBorder !== border) tokens['--we-role-field-border'] = fieldBorder;

  const family = tally(s.words.map((w) => [w.family, w.chars]))[0]?.[0] ?? s.body.family;
  if (family) tokens['--we-font-family'] = family;
  const heading = tally(s.headings.map((h) => [h, 1]))[0]?.[0];
  if (heading && heading !== family) tokens['--we-theme-heading-font-family'] = heading;
  const mono = tally(s.code.map((c) => [c, 1]))[0]?.[0];
  if (mono && mono !== family) tokens['--we-font-mono'] = mono;

  const surfaceRadius = tally(s.fills.filter((f) => f.colour === surface).map((f) => [f.radius, f.area]))[0]?.[0];
  if (surfaceRadius && surfaceRadius !== '0px') tokens['--we-theme-surface-radius'] = surfaceRadius;
  const controlRadius = tally(s.controls.map((c) => [c.radius, 1]))[0]?.[0];
  if (controlRadius) tokens['--we-theme-control-radius'] = controlRadius;
  const inputRadius = tally(s.fields.map((f) => [f.radius, 1]))[0]?.[0];
  if (inputRadius) tokens['--we-theme-input-radius'] = inputRadius;

  /*
    Spacing families, from the room the design keeps restating for the same job. Taken only on two
    or more readings, since one is a habit of one place, not the design's; the rest is reported. A
    group or region gap is not guessed: both are column gaps like a stack's, told apart only by what
    is inside, so the column gaps by count are in the report for a person to name.
  */
  const mode = (values) => {
    const [best] = tally(values.map((v) => [v, 1]));
    return best && best[1] >= 2 ? best[0] : undefined;
  };
  const length = (n) => (n === undefined ? undefined : `${n}px`);
  const gaps = s.gaps ?? [];
  const insets = s.insets ?? [];
  /*
    The rest of the gaps, in rows and columns alike, since how closely things belong decides the
    room and not which way they run: the two commonest values, the closer `related` and the looser
    `peers`. One recurring value alone is reported, since it could be either.
  */
  const [first, second] = tally(gaps.filter((g) => !g.lines && !g.icon).map((g) => [g.gap, 1])).filter(
    ([, n]) => n >= 2,
  );
  const [related, peers] = first && second ? [first[0], second[0]].sort((a, b) => a - b) : [];
  const families = {
    '--we-theme-lines-gap': mode(gaps.filter((g) => g.lines).map((g) => g.gap)),
    '--we-theme-tight-gap': mode(gaps.filter((g) => g.icon).map((g) => g.gap)),
    '--we-theme-related-gap': related,
    '--we-theme-peers-gap': peers,
    '--we-theme-surface-padding': mode(
      insets.filter((i) => i.kind === 'box' && i.fill === surface && i.x === i.y).map((i) => i.x),
    ),
    '--we-theme-item-padding-x': mode(insets.filter((i) => i.kind === 'item').map((i) => i.x)),
    '--we-theme-item-padding-y': mode(insets.filter((i) => i.kind === 'item').map((i) => i.y)),
    '--we-theme-bar-padding-x': mode(insets.filter((i) => i.kind === 'bar').map((i) => i.x)),
    '--we-theme-bar-padding-y': mode(insets.filter((i) => i.kind === 'bar').map((i) => i.y)),
    '--we-theme-gutter': mode(insets.filter((i) => i.kind === 'gutter' && i.even).map((i) => i.x)),
  };
  for (const [variable, value] of Object.entries(families)) if (value !== undefined) tokens[variable] = length(value);

  const scheme = page ? (describeColour(page).lightness < 0.5 ? 'dark' : 'light') : undefined;

  const top = (rows, n = 5) =>
    rows
      .slice(0, n)
      .map(([k, v]) => `${k} (${Math.round(v)})`)
      .join(', ');
  report.push(`fills by area: ${top(fills)}`);
  report.push(`text colours by characters: ${top(tally(s.words.map((w) => [w.colour, w.chars])))}`);
  report.push(`type sizes by characters: ${top(tally(s.words.map((w) => [w.size, w.chars])), 8)}`);
  report.push(`weights by characters: ${top(tally(s.words.map((w) => [w.weight, w.chars])))}`);
  report.push(`control heights: ${top(tally(s.controls.map((c) => [`${Math.round(c.height)}px`, 1])))}`);
  report.push(`shadows: ${top(tally(s.shadows.map((x) => [x, 1])), 3)}`);
  report.push(
    `column gaps by count (peers, group, region): ${top(tally(gaps.filter((g) => !g.across).map((g) => [`${g.gap}px`, 1])), 6)}`,
  );
  report.push(`row gaps by count: ${top(tally(gaps.filter((g) => g.across).map((g) => [`${g.gap}px`, 1])), 6)}`);
  return { tokens, scheme, report };
}

/** The draft as a stylesheet `theme:from-tokens` reads. */
export function tokensCss(picked, source) {
  const lines = Object.entries(picked.tokens).map(([k, v]) => `  ${k}: ${v};`);
  if (picked.scheme) lines.unshift(`  color-scheme: ${picked.scheme};`);
  return `/* A first draft measured from ${source}: check each line against the design. */\n:root {\n${lines.join('\n')}\n}\n`;
}
