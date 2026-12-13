/**
 * The chart engine draws its check cases: a seasons wheel with a node in the centre, a year dial with
 * a chart nested in its middle, activity bars, an events timeline on a clock and a roadmap.
 *
 * Pixel claims, measured rather than looked at: the centre node sits on the wheel's centre and fits
 * inside its innermost ring; the nested pie is drawn inside the dial's free disc; the timeline's now
 * line meets the end of the lived band. `WE_BROWSER_SHOTS=<dir>` photographs each.
 */
export const name = 'Charts: wheel, dial, activity, timeline and roadmap drawn, slots placed';
export const scenario = 'vis:charts';
export const widths = [920];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await screenshot('vis-all');

  const m = await evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
    };
    const within = (id) => document.getElementById(id);
    const count = (id, sel) => within(id)?.querySelectorAll(sel).length ?? 0;
    const wheel = within('vis-wheel');
    const wheelSvg = wheel?.querySelector('svg');
    const wheelSlot = wheel?.querySelector('.we-vis-slot');
    const months = [...(wheel?.querySelectorAll('path[data-mark]') ?? [])];
    const dial = within('vis-dial');
    const nested = dial?.querySelector('.we-vis-slot .we-vis svg');
    const terms = [...(dial?.querySelectorAll(':scope > div > .we-vis > svg path[data-mark]') ?? [])];
    const timeline = within('vis-timeline');
    const lines = [...(timeline?.querySelectorAll('line') ?? [])];
    const nowLine = lines.find((l) => l.getAttribute('stroke')?.includes('danger'));
    const lived = [...(timeline?.querySelectorAll('rect') ?? [])].find(
      (r) => !r.hasAttribute('data-mark') && r.getAttribute('clip-path'),
    );
    return {
      wheel: box(wheelSvg),
      wheelSlot: box(wheelSlot),
      wheelSlotText: wheelSlot?.textContent ?? '',
      monthBoxes: months.map(box),
      dialArcs: terms.length,
      dial: box(dial?.querySelector('svg')),
      nested: box(nested),
      nestedArcs: nested?.querySelectorAll('path[data-mark]').length ?? 0,
      bars: count('vis-activity', 'rect[data-mark]'),
      events: count('vis-timeline', 'circle[data-mark]'),
      spans: count('vis-timeline', 'rect[data-mark]'),
      nowX: nowLine ? Number(nowLine.getAttribute('x1')) : null,
      livedEnd: lived ? Number(lived.getAttribute('x')) + Number(lived.getAttribute('width')) : null,
      roadmap: count('vis-roadmap', 'rect[data-mark]'),
      // Whether the first and last datum on a time axis lie inside the plot, or are cut by its edge.
      edges: ['vis-activity', 'vis-timeline'].map((id) => {
        const root = within(id);
        const clip = root?.querySelector('clipPath rect');
        const left = Number(clip?.getAttribute('x'));
        const right = left + Number(clip?.getAttribute('width'));
        const extents = [...(root?.querySelectorAll('[data-mark]') ?? [])].map((el) =>
          el.tagName === 'circle'
            ? [
                Number(el.getAttribute('cx')) - Number(el.getAttribute('r')),
                Number(el.getAttribute('cx')) + Number(el.getAttribute('r')),
              ]
            : [Number(el.getAttribute('x')), Number(el.getAttribute('x')) + Number(el.getAttribute('width'))],
        );
        return {
          id,
          left,
          right,
          min: Math.min(...extents.map((e) => e[0])),
          max: Math.max(...extents.map((e) => e[1])),
        };
      }),
      roadmapLabels: [...(within('vis-roadmap')?.querySelectorAll('text') ?? [])].map((t) => t.textContent),
    };
  });

  for (const id of ['wheel', 'dial', 'activity', 'timeline', 'roadmap']) {
    await screenshot(`vis-${id}`, `#vis-${id}`);
  }

  if (!m.wheel) return ['no wheel drawn'];
  if (m.monthBoxes.length !== 16)
    problems.push(`wheel draws ${m.monthBoxes.length} segments, expected 16 (4 seasons, 12 months)`);
  if (!/2027/.test(m.wheelSlotText)) problems.push('wheel centre slot does not hold its node');
  if (m.wheelSlot) {
    const dx = Math.abs(m.wheelSlot.cx - m.wheel.cx);
    const dy = Math.abs(m.wheelSlot.cy - m.wheel.cy);
    if (dx > 1.5 || dy > 1.5)
      problems.push(`centre slot is off the wheel's centre by ${dx.toFixed(1)}, ${dy.toFixed(1)}`);
    // The months ring starts at 46% of the radius: the slot must fit inside it.
    const free = (m.wheel.w / 2 - 4) * 0.46 * 2;
    if (m.wheelSlot.w > free + 1)
      problems.push(
        `centre slot is ${m.wheelSlot.w.toFixed(0)}px wide, wider than the free disc (${free.toFixed(0)}px)`,
      );
  }
  if (m.dialArcs !== 3) problems.push(`dial draws ${m.dialArcs} term arcs, expected 3`);
  if (!m.nested || m.nestedArcs !== 3) problems.push('the dial does not nest the week pie in its centre');
  else if (m.dial) {
    const free = (m.dial.w / 2 - 4) * 0.74 * 2;
    if (m.nested.w > free + 1)
      problems.push(`nested pie (${m.nested.w.toFixed(0)}px) overflows the dial's free disc (${free.toFixed(0)}px)`);
    if (Math.abs(m.nested.cx - m.dial.cx) > 1.5) problems.push('nested pie is off the dial centre');
  }
  if (m.bars !== 28) problems.push(`activity draws ${m.bars} bar segments, expected 28`);
  if (m.events !== 3 || m.spans !== 2)
    problems.push(`timeline draws ${m.events} events and ${m.spans} spans, expected 3 and 2`);
  if (m.nowX === null || m.livedEnd === null) problems.push('timeline has no now line or no lived band');
  else if (Math.abs(m.nowX - m.livedEnd) > 1)
    problems.push(`now line (${m.nowX}) does not meet the lived band's end (${m.livedEnd})`);
  for (const e of m.edges) {
    if (e.min < e.left - 0.5 || e.max > e.right + 0.5)
      problems.push(
        `${e.id}: data runs from ${e.min.toFixed(1)} to ${e.max.toFixed(1)}, past the plot (${e.left.toFixed(1)}–${e.right.toFixed(1)}), so the edge cuts it`,
      );
  }
  if (m.roadmap !== 5) problems.push(`roadmap draws ${m.roadmap} bars, expected 5`);
  if (!m.roadmapLabels.includes('Prototype')) problems.push('roadmap bars are not labelled');
  return problems;
}
