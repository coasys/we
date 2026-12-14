/**
 * Generated pictures for the sample: portraits, garden "photographs" and the space's decorations.
 *
 * Portraits and photographs stand in for what members upload, so they are fixed colours, written as
 * `data:` URLs into the records (`agent.avatar`, `ImageBlock.src`, `LinkBlock.thumbnail`) the way an
 * upload would arrive. A theme must not recolour a photograph.
 *
 * The decorations — the space banner, its crest, the empty-state drawings — are the space's own
 * marks and follow the theme: they are inline SVG drawn through `we-html`, whose fills name role
 * variables (`var(--we-role-accent)`), so Paper and Dusk repaint them like any other component.
 */

/** A seeded generator, as the mock's: the same seed draws the same picture on every load. */
export function rng(seed: number | string): () => number {
  let s = typeof seed === 'number' ? seed : [...String(seed)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Numbers to one decimal place, which is all a picture this size can show and halves its weight. */
const n = (v: number) => Math.round(v * 10) / 10;
const svgUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' '))}`;

// ------------------------------------------------------------------------------------- portraits

const SKIN = ['#f3d2b8', '#e8b994', '#d29b72', '#b07850', '#8a5a3a', '#5e3c28'];
const HAIR = ['#2b211c', '#4a3122', '#7b4a2a', '#b67a3d', '#d9b37a', '#9a9a9a', '#1d1d24', '#6b2f2a'];
const BG = ['#cfe3c8', '#f2dcc0', '#d7dcef', '#f0d0d4', '#d6e8e4', '#efe3b8', '#e2d4ec', '#c9dde9'];
const CLOTH = ['#3d6b4f', '#c4643a', '#3f5a8a', '#8a4b6b', '#d1a03b', '#4c7f84', '#6b5a9a', '#7a8a3a'];

export interface Look {
  style?: number;
  skin?: string;
  hair?: string;
}

/** A face, drawn from a member's id and name and the hints they gave. */
export function portrait(id: string, name: string, look: Look = {}): string {
  const r = rng(id + name);
  const pick = (a: string[]) => a[Math.floor(r() * a.length)];
  const skin = look.skin ?? pick(SKIN);
  const hair = look.hair ?? pick(HAIR);
  const bg = pick(BG);
  const cloth = pick(CLOTH);
  const style = look.style ?? Math.floor(r() * 6);
  const hairShapes = [
    `<path d="M20 30c0-9 5.5-14 12-14s12 5 12 14c-2-4-5-6.5-12-6.5S22 26 20 30z" fill="${hair}"/>`,
    `<path d="M18.5 33c0-11 6-17.5 13.5-17.5S45.5 22 45.5 33v13c-2 1-4 1-5.5 0V31c-2.5-3-5-4.5-8-4.5s-5.5 1.5-8 4.5v15c-1.5 1-3.5 1-5.5 0z" fill="${hair}"/>`,
    `<circle cx="32" cy="12.5" r="5.5" fill="${hair}"/><path d="M20 30c0-9 5.5-14 12-14s12 5 12 14c-1.5-5-6-7.5-12-7.5S21.5 25 20 30z" fill="${hair}"/>`,
    `<g fill="${hair}"><circle cx="23" cy="24" r="5"/><circle cx="28" cy="19" r="5.5"/><circle cx="35" cy="18.5" r="5.5"/><circle cx="41" cy="23" r="5"/><circle cx="21.5" cy="30" r="3.5"/><circle cx="42.5" cy="30" r="3.5"/></g>`,
    `<path d="M19.5 29c0-9 5.5-14.5 12.5-14.5S44.5 20 44.5 29z" fill="${cloth}"/><rect x="18.5" y="26.5" width="27" height="5" rx="2.5" fill="${cloth}" opacity=".85"/><circle cx="32" cy="13.5" r="2.6" fill="${cloth}"/>`,
    `<path d="M20.5 28c1-8 5.5-11.5 11.5-11.5 6.5 0 11 4 11.5 11-3-3.5-9-5-16-3.5-3 .7-5 2-7 4z" fill="${hair}"/>`,
  ];
  return svgUrl(
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><rect width="64" height="64" fill="${bg}"/><path d="M10 64c1.5-11 10-17.5 22-17.5S52.5 53 54 64z" fill="${cloth}"/><rect x="28" y="38" width="8" height="10" rx="3" fill="${skin}"/><ellipse cx="32" cy="31" rx="11" ry="12.5" fill="${skin}"/>${hairShapes[style]}</svg>`,
  );
}

// ------------------------------------------------------------------------------------- photographs

type Scene = (r: () => number, w: number, h: number) => string;

const SCENES: Record<string, Scene> = {
  beds(r, w, h) {
    let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4c9a0"/><stop offset=".55" stop-color="#f7e2c4"/><stop offset="1" stop-color="#e9dcc4"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#sky)"/><circle cx="${n(w * 0.72)}" cy="${n(h * 0.36)}" r="${n(h * 0.09)}" fill="#fff4dc" opacity=".95"/><path d="M0 ${n(h * 0.46)} C ${n(w * 0.2)} ${n(h * 0.4)}, ${n(w * 0.4)} ${n(h * 0.47)}, ${n(w * 0.6)} ${n(h * 0.43)} S ${w} ${n(h * 0.44)}, ${w} ${n(h * 0.44)} V ${h} H0z" fill="#9aa88a"/><path d="M0 ${n(h * 0.5)} C ${n(w * 0.3)} ${n(h * 0.47)}, ${n(w * 0.7)} ${n(h * 0.52)}, ${w} ${n(h * 0.49)} V ${h} H0z" fill="#6f7d5f"/>`;
    for (let i = 0; i < 9; i++) {
      const x = w * (0.05 + i * 0.11 + r() * 0.02);
      s += `<path d="M${n(x)} ${n(h * 0.48)} l ${n(h * 0.015)} -${n(h * (0.08 + r() * 0.06))} l ${n(h * 0.015)} ${n(h * 0.12)}" fill="#4d5a43" opacity=".7"/>`;
    }
    for (let i = 0; i < 4; i++) {
      const y0 = h * (0.56 + i * 0.12);
      const inset = w * (0.3 - i * 0.09);
      const x0 = inset - w * 0.05;
      const x1 = w - inset * 0.6;
      const th = h * (0.05 + i * 0.025);
      s += `<path d="M${n(x0)} ${n(y0)} L${n(x1)} ${n(y0)} L${n(x1 + w * 0.03)} ${n(y0 + th)} L${n(x0 - w * 0.06)} ${n(y0 + th)}z" fill="#c9a86a"/><path d="M${n(x0 - w * 0.06)} ${n(y0 + th)} L${n(x1 + w * 0.03)} ${n(y0 + th)} L${n(x1 + w * 0.03)} ${n(y0 + th + h * 0.025)} L${n(x0 - w * 0.06)} ${n(y0 + th + h * 0.025)}z" fill="#7a5a3a"/>`;
      for (let k = 0; k < 14; k++) {
        const kx = x0 + (x1 - x0) * (k / 14) + r() * 10;
        s += `<path d="M${n(kx)} ${n(y0 + th * 0.5)} l ${n(3 + r() * 4)} -${n(4 + r() * 5)}" stroke="#e8cf92" stroke-width="2" stroke-linecap="round"/>`;
      }
    }
    return s;
  },
  frost(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#2f4a46"/>`;
    for (let i = 0; i < 16; i++) {
      const cx = r() * w;
      const cy = r() * h;
      const rad = h * (0.14 + r() * 0.16);
      const rot = r() * 360;
      const g = ['#4f7a6e', '#5d8a7a', '#3f6a60', '#6c9a88'][i % 4];
      s += `<g transform="translate(${n(cx)} ${n(cy)}) rotate(${n(rot)})"><ellipse rx="${n(rad)}" ry="${n(rad * 0.55)}" fill="${g}"/><path d="M${n(-rad)} 0 H${n(rad)}" stroke="#b7d3c9" stroke-width="2.5" opacity=".7"/>`;
      for (let v = -3; v <= 3; v++)
        s += `<path d="M${n(v * rad * 0.25)} 0 l ${n(rad * 0.18)} ${n(rad * 0.4 * (v % 2 ? 1 : -1))}" stroke="#b7d3c9" stroke-width="1.5" opacity=".5"/>`;
      s += `</g>`;
    }
    for (let i = 0; i < 160; i++)
      s += `<circle cx="${n(r() * w)}" cy="${n(r() * h)}" r="${n(0.6 + r() * 1.6)}" fill="#eef7f6" opacity="${n(0.35 + r() * 0.5)}"/>`;
    return s;
  },
  harvest(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#e7d9c2"/><rect y="${n(h * 0.62)}" width="${w}" height="${n(h * 0.38)}" fill="#b98d5c"/>`;
    const fruit = ['#d9772f', '#e39a35', '#c9532f', '#e3b04a', '#a8402c', '#7f9a46'];
    for (let i = 0; i < 26; i++) {
      const cx = w * (0.12 + r() * 0.76);
      const cy = h * (0.3 + r() * 0.36);
      const rad = h * (0.06 + r() * 0.07);
      const c = fruit[Math.floor(r() * fruit.length)];
      s += `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rad * 1.15)}" ry="${n(rad)}" fill="${c}"/><ellipse cx="${n(cx - rad * 0.35)}" cy="${n(cy - rad * 0.35)}" rx="${n(rad * 0.35)}" ry="${n(rad * 0.2)}" fill="#fff" opacity=".25"/>`;
    }
    s += `<rect x="${n(w * 0.08)}" y="${n(h * 0.6)}" width="${n(w * 0.84)}" height="${n(h * 0.3)}" rx="6" fill="#8c6239"/><rect x="${n(w * 0.08)}" y="${n(h * 0.68)}" width="${n(w * 0.84)}" height="${n(h * 0.04)}" fill="#a87a4a"/><rect x="${n(w * 0.08)}" y="${n(h * 0.79)}" width="${n(w * 0.84)}" height="${n(h * 0.04)}" fill="#a87a4a"/>`;
    return s;
  },
  hive(r, w, h) {
    let s = `<defs><linearGradient id="hs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9d8e4"/><stop offset="1" stop-color="#eef1ef"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#hs)"/><path d="M0 ${n(h * 0.7)} Q ${n(w * 0.5)} ${n(h * 0.62)} ${w} ${n(h * 0.7)} V${h} H0z" fill="#f7f8f6"/>`;
    for (let i = 0; i < 7; i++) {
      const x = w * (0.05 + i * 0.15);
      s += `<path d="M${n(x)} ${n(h * 0.68)} l ${n(w * 0.03)} -${n(h * (0.3 + r() * 0.15))} l ${n(w * 0.03)} ${n(h * 0.45)}" fill="#55655a" opacity=".55"/>`;
    }
    for (const [fx, c] of [
      [0.25, '#d65f3c'],
      [0.55, '#e0a73c'],
    ] as const) {
      const x = w * fx;
      const bw = w * 0.2;
      const y = h * 0.34;
      s += `<rect x="${n(x)}" y="${n(y)}" width="${n(bw)}" height="${n(h * 0.42)}" rx="4" fill="#3a3530"/><rect x="${n(x + 4)}" y="${n(y + 4)}" width="${n(bw - 8)}" height="${n(h * 0.42 - 8)}" rx="3" fill="${c}"/>`;
      for (let k = 1; k < 4; k++)
        s += `<rect x="${n(x + 4)}" y="${n(y + (h * 0.42 * k) / 4)}" width="${n(bw - 8)}" height="2" fill="#000" opacity=".15"/>`;
      s += `<path d="M${n(x - 8)} ${n(y)} h${n(bw + 16)} l-6 -${n(h * 0.06)} h-${n(bw + 4)}z" fill="#5a4a3a"/><path d="M${n(x - 8)} ${n(y - h * 0.065)} q ${n(bw / 2 + 8)} -${n(h * 0.05)} ${n(bw + 16)} 0" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/><rect x="${n(x + bw * 0.35)}" y="${n(y + h * 0.36)}" width="${n(bw * 0.3)}" height="4" rx="2" fill="#2a2520"/>`;
    }
    for (let i = 0; i < 70; i++)
      s += `<circle cx="${n(r() * w)}" cy="${n(r() * h * 0.7)}" r="${n(0.8 + r() * 1.6)}" fill="#fff" opacity=".85"/>`;
    return s;
  },
  seeds(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#efe6d4"/>`;
    const fills = ['#7a4a2a', '#c2a36a', '#3d3a34', '#b85a3a', '#e8d6a8', '#6a7a3a', '#a86a8a', '#d4a03a'];
    for (let row = 0; row < 2; row++) {
      const base = h * (0.46 + row * 0.42);
      s += `<rect x="0" y="${n(base)}" width="${w}" height="${n(h * 0.035)}" fill="#9a7650"/>`;
      let x = w * 0.04;
      while (x < w * 0.92) {
        const jw = w * (0.08 + r() * 0.05);
        const jh = h * (0.22 + r() * 0.12);
        const f = fills[Math.floor(r() * fills.length)];
        s += `<rect x="${n(x)}" y="${n(base - jh)}" width="${n(jw)}" height="${n(jh)}" rx="6" fill="#dfe8e6" opacity=".9"/><rect x="${n(x + 3)}" y="${n(base - jh * 0.72)}" width="${n(jw - 6)}" height="${n(jh * 0.72 - 3)}" rx="4" fill="${f}"/><rect x="${n(x + jw * 0.1)}" y="${n(base - jh - 7)}" width="${n(jw * 0.8)}" height="9" rx="2" fill="#8a8a82"/><rect x="${n(x + jw * 0.18)}" y="${n(base - jh * 0.5)}" width="${n(jw * 0.64)}" height="${n(jh * 0.2)}" rx="2" fill="#fbf6ea"/>`;
        x += jw + w * 0.02;
      }
    }
    return s;
  },
  wreath(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#3e5a6e"/><rect x="${n(w * 0.2)}" width="${n(w * 0.6)}" height="${h}" fill="#4a6a80"/>`;
    const cx = w / 2;
    const cy = h / 2;
    const R = h * 0.3;
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const rr = R + (r() - 0.5) * h * 0.08;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      s += `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(h * 0.05)}" ry="${n(h * 0.018)}" transform="rotate(${n((a * 180) / Math.PI + 60 + r() * 50)} ${n(x)} ${n(y)})" fill="${['#2f5a3a', '#3f7048', '#557f4a', '#264a30'][i % 4]}"/>`;
    }
    for (let i = 0; i < 18; i++) {
      const a = r() * Math.PI * 2;
      const rr = R + (r() - 0.5) * h * 0.06;
      s += `<circle cx="${n(cx + Math.cos(a) * rr)}" cy="${n(cy + Math.sin(a) * rr)}" r="${n(h * 0.014)}" fill="#c8323a"/>`;
    }
    s += `<path d="M${n(cx - 14)} ${n(cy + R + 6)} l14 -10 l14 10 l-6 24 l-8 -14 l-8 14z" fill="#d9a441"/>`;
    return s;
  },
  potluck(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#7a5236"/><rect x="${n(w * 0.06)}" y="${n(h * 0.1)}" width="${n(w * 0.88)}" height="${n(h * 0.8)}" rx="6" fill="#efe4cf"/>`;
    for (let i = 0; i < 12; i++)
      s += `<rect x="${n(w * 0.06 + i * w * 0.075)}" y="${n(h * 0.1)}" width="${n(w * 0.035)}" height="${n(h * 0.8)}" fill="#d9644a" opacity=".16"/>`;
    const dishes = [
      ['#e2873a', '#f6c06a'],
      ['#5d8a4a', '#9cc072'],
      ['#b8433a', '#e07a5a'],
      ['#e6c76a', '#fff1b8'],
      ['#6a4a8a', '#a882c4'],
      ['#c9a26a', '#e8d2a0'],
    ];
    const pos = [
      [0.22, 0.32],
      [0.5, 0.3],
      [0.78, 0.34],
      [0.3, 0.68],
      [0.58, 0.7],
      [0.82, 0.68],
    ];
    pos.forEach(([fx, fy], i) => {
      const [a, b] = dishes[i];
      const R = h * (0.12 + r() * 0.04);
      s += `<circle cx="${n(w * fx)}" cy="${n(h * fy)}" r="${n(R + 6)}" fill="#fff" opacity=".95"/><circle cx="${n(w * fx)}" cy="${n(h * fy)}" r="${n(R)}" fill="${a}"/>`;
      for (let k = 0; k < 9; k++)
        s += `<circle cx="${n(w * fx + (r() - 0.5) * R * 1.3)}" cy="${n(h * fy + (r() - 0.5) * R * 1.3)}" r="${n(R * (0.1 + r() * 0.12))}" fill="${b}"/>`;
    });
    s += `<circle cx="${n(w * 0.4)}" cy="${n(h * 0.5)}" r="${n(h * 0.035)}" fill="#fff5d6"/><circle cx="${n(w * 0.4)}" cy="${n(h * 0.5)}" r="${n(h * 0.07)}" fill="#ffd27a" opacity=".25"/>`;
    return s;
  },
  tools(_r, w, h) {
    let s = `<defs><pattern id="pg" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="2.2" fill="#a88a62"/></pattern></defs><rect width="${w}" height="${h}" fill="#d8c3a0"/><rect width="${w}" height="${h}" fill="url(#pg)"/>`;
    for (let i = 0; i < 6; i++) {
      const x = w * (0.12 + i * 0.15);
      const top = h * 0.14;
      const handle = ['#8a5a32', '#c47a3a', '#5a7a5a', '#3a5a7a'][i % 4];
      s += `<rect x="${n(x - 5)}" y="${n(top)}" width="10" height="${n(h * 0.42)}" rx="5" fill="${handle}"/>`;
      if (i % 3 === 0)
        s += `<path d="M${n(x - 16)} ${n(top + h * 0.42)} h32 l-6 ${n(h * 0.26)} q-10 10 -20 0z" fill="#8f9a9e"/>`;
      else if (i % 3 === 1)
        for (let t = -1; t <= 1; t++)
          s += `<rect x="${n(x + t * 10 - 2.5)}" y="${n(top + h * 0.42)}" width="5" height="${n(h * 0.3)}" rx="2" fill="#7f8a8e"/>`;
      else
        s += `<path d="M${n(x - 4)} ${n(top + h * 0.42)} h8 l8 ${n(h * 0.22)} l-12 ${n(h * 0.08)} l-12 -${n(h * 0.08)}z" fill="#a0a8aa"/>`;
    }
    return s;
  },
  compost(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#bfcdb8"/><rect y="${n(h * 0.68)}" width="${w}" height="${n(h * 0.32)}" fill="#7e6a4a"/>`;
    for (let b = 0; b < 3; b++) {
      const x = w * (0.06 + b * 0.31);
      const bw = w * 0.27;
      s += `<path d="M${n(x)} ${n(h * 0.75)} q ${n(bw / 2)} -${n(h * (0.25 + b * 0.05))} ${n(bw)} 0z" fill="${['#4a3a28', '#5e4a30', '#6e5a3a'][b]}"/>`;
      for (let k = 0; k < 8; k++)
        s += `<rect x="${n(x)}" y="${n(h * 0.38 + k * h * 0.05)}" width="${n(bw)}" height="${n(h * 0.03)}" fill="#a07a4a" opacity="${k % 2 ? 0.9 : 0.75}"/>`;
      s += `<rect x="${n(x - 4)}" y="${n(h * 0.32)}" width="8" height="${n(h * 0.48)}" fill="#7a5a32"/><rect x="${n(x + bw - 4)}" y="${n(h * 0.32)}" width="8" height="${n(h * 0.48)}" fill="#7a5a32"/>`;
    }
    for (let i = 0; i < 30; i++)
      s += `<circle cx="${n(r() * w)}" cy="${n(h * 0.7 + r() * h * 0.3)}" r="${n(1 + r() * 2.5)}" fill="#5a4a30" opacity=".6"/>`;
    return s;
  },
  coldframe(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#cfd9cf"/><rect y="${n(h * 0.62)}" width="${w}" height="${n(h * 0.38)}" fill="#8a7352"/>`;
    for (let i = 0; i < 40; i++)
      s += `<circle cx="${n(r() * w)}" cy="${n(h * 0.64 + r() * h * 0.36)}" r="${n(1 + r() * 2)}" fill="#6a5638" opacity=".7"/>`;
    const x0 = w * 0.14;
    const x1 = w * 0.86;
    const yb = h * 0.82;
    const yf = h * 0.6;
    const yt = h * 0.34;
    s += `<path d="M${n(x0)} ${n(yb)} V${n(yf)} L${n(x1)} ${n(yt + h * 0.06)} V${n(yb)}z" fill="#9a6a3e"/><path d="M${n(x0)} ${n(yf)} L${n(x1)} ${n(yt + h * 0.06)} L${n(x1 - w * 0.05)} ${n(yt - h * 0.04)} L${n(x0 - w * 0.02)} ${n(yf - h * 0.12)}z" fill="#f3efe4"/>`;
    for (let k = 0; k < 3; k++) {
      const a = k / 3;
      const b = (k + 1) / 3;
      const px = (t: number) => x0 - w * 0.02 + (x1 - w * 0.05 - (x0 - w * 0.02)) * t;
      const py = (t: number) => yf - h * 0.12 + (yt - h * 0.04 - (yf - h * 0.12)) * t;
      const qx = (t: number) => x0 + (x1 - x0) * t;
      const qy = (t: number) => yf + (yt + h * 0.06 - yf) * t;
      s += `<path d="M${n(px(a) + 10)} ${n(py(a) + 8)} L${n(px(b) - 6)} ${n(py(b) + 8)} L${n(qx(b) - 8)} ${n(qy(b) - 8)} L${n(qx(a) + 8)} ${n(qy(a) - 8)}z" fill="#bfe0e6" opacity=".85"/><path d="M${n(px(a) + 22)} ${n(py(a) + 14)} L${n(qx(a) + 40)} ${n(qy(a) - 14)}" stroke="#fff" stroke-width="4" opacity=".6"/>`;
    }
    for (let i = 0; i < 12; i++) {
      const sx = x0 + 20 + (i * (x1 - x0 - 40)) / 11;
      s += `<path d="M${n(sx)} ${n(yb)} v-${n(h * 0.06)}" stroke="#4f7a3a" stroke-width="3"/><ellipse cx="${n(sx - 6)}" cy="${n(yb - h * 0.065)}" rx="7" ry="4" fill="#6a9a48"/><ellipse cx="${n(sx + 6)}" cy="${n(yb - h * 0.07)}" rx="7" ry="4" fill="#7aaa52"/>`;
    }
    s += `<rect x="${n(x0)}" y="${n(yb - 4)}" width="${n(x1 - x0)}" height="${n(h * 0.06)}" fill="#7a5230"/>`;
    return s;
  },
  bloom(r, w, h) {
    let s = `<rect width="${w}" height="${h}" fill="#e9eef0"/><rect y="${n(h * 0.8)}" width="${w}" height="${n(h * 0.2)}" fill="#8aa078"/>`;
    for (let i = 0; i < 6; i++) {
      const x = w * (0.1 + i * 0.16 + r() * 0.04);
      const c = ['#d65a7a', '#e88aa0', '#b8406a', '#f0b0c0', '#9a3a5a', '#e46a5a'][i];
      s += `<path d="M${n(x)} ${h} V${n(h * (0.1 + r() * 0.15))}" stroke="#5a7a4a" stroke-width="4"/>`;
      for (let k = 0; k < 6; k++) {
        const y = h * (0.2 + k * 0.11);
        const R = h * (0.065 - k * 0.004);
        const bx = x + (k % 2 ? 9 : -9);
        s += `<circle cx="${n(bx)}" cy="${n(y)}" r="${n(R)}" fill="${c}"/><circle cx="${n(bx)}" cy="${n(y)}" r="${n(R * 0.25)}" fill="#f6e08a"/>`;
      }
    }
    return s;
  },
};

/** A garden photograph as a `data:` URL, cropped to fill whatever box shows it. */
export function photo(name: string, seed = 1, w = 800, h = 520): string {
  const scene = SCENES[name];
  if (!scene) throw new Error(`no scene "${name}"`);
  const r = rng(seed * 97 + name.length);
  return svgUrl(
    `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${scene(r, w, h)}</svg>`,
  );
}

// ------------------------------------------------------------------------------------- decorations

/**
 * The space's banner: hollyhock stalks on the accent's tint, each stalk's blossoms in a role colour.
 * Inline SVG for `we-html`, so the fills are the theme's.
 */
export function bannerSvg(seed = 3): string {
  const r = rng(seed);
  const w = 480;
  const h = 120;
  let s = `<rect width="${w}" height="${h}" fill="var(--we-role-accent-soft)"/><path d="M0 ${n(h * 0.78)} Q ${n(w * 0.3)} ${n(h * 0.68)} ${n(w * 0.6)} ${n(h * 0.78)} T ${w} ${n(h * 0.74)} V${h} H0z" fill="var(--we-role-accent)" opacity=".18"/>`;
  for (let i = 0; i < 13; i++) {
    const x = 18 + i * 36 + r() * 10;
    const top = h * (0.18 + r() * 0.35);
    const tone = ['--we-role-pink', '--we-role-accent', '--we-role-orange', '--we-role-purple'][i % 4];
    s += `<path d="M${n(x)} ${h} V${n(top)}" stroke="var(--we-role-accent)" stroke-opacity=".45" stroke-width="2"/>`;
    for (let k = 0; k < 4; k++)
      s += `<circle cx="${n(x + (k % 2 ? 5 : -5))}" cy="${n(top + k * 13)}" r="${n(6 - k * 0.6)}" fill="var(${tone})" opacity="${n(0.75 - k * 0.1)}"/>`;
  }
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style="display:block">${s}</svg>`;
}

/** The space's crest: a hollyhock stalk on the accent. */
export const CREST_SVG = `<svg viewBox="0 0 48 48" width="100%" height="100%" style="display:block"><rect width="48" height="48" fill="var(--we-role-accent)"/><path d="M24 40V14" stroke="var(--we-role-on-accent)" stroke-width="2.2" stroke-linecap="round"/><g fill="var(--we-role-on-accent)"><circle cx="24" cy="12" r="4"/><circle cx="19" cy="19" r="4.4" opacity=".92"/><circle cx="29" cy="24" r="4.6" opacity=".85"/><circle cx="19" cy="30" r="4.2" opacity=".78"/></g><circle cx="19" cy="19" r="1.3" fill="var(--we-role-accent)"/><circle cx="29" cy="24" r="1.3" fill="var(--we-role-accent)"/></svg>`;

const EMPTY_MOTIFS: Record<string, string> = {
  sprout: `<path d="M60 92V62" stroke="var(--we-role-accent)" stroke-width="3" stroke-linecap="round"/><path d="M60 66c0-12-9-18-21-18 0 12 9 18 21 18z" fill="var(--we-role-accent)" opacity=".5"/><path d="M60 60c0-10 7-17 20-17 0 12-8 17-20 17z" fill="var(--we-role-accent)" opacity=".8"/>`,
  bell: `<path d="M42 78V62a18 18 0 0 1 36 0v16l5 6H37z" fill="var(--we-role-accent)" opacity=".7"/><circle cx="60" cy="88" r="5" fill="var(--we-role-accent)"/>`,
  search: `<circle cx="56" cy="62" r="17" fill="none" stroke="var(--we-role-accent)" stroke-width="5"/><path d="m69 75 12 12" stroke="var(--we-role-accent)" stroke-width="6" stroke-linecap="round"/>`,
  chat: `<path d="M36 44h48a6 6 0 0 1 6 6v26a6 6 0 0 1-6 6H58l-12 10V82h-10a6 6 0 0 1-6-6V50a6 6 0 0 1 6-6z" fill="var(--we-role-accent)" opacity=".7"/><circle cx="48" cy="63" r="3" fill="var(--we-role-on-accent)"/><circle cx="60" cy="63" r="3" fill="var(--we-role-on-accent)"/><circle cx="72" cy="63" r="3" fill="var(--we-role-on-accent)"/>`,
  calendar: `<rect x="36" y="44" width="48" height="44" rx="7" fill="var(--we-role-accent)" opacity=".7"/><rect x="36" y="44" width="48" height="12" rx="6" fill="var(--we-role-accent)"/><circle cx="60" cy="72" r="6" fill="var(--we-role-on-accent)"/>`,
};

/** An empty state's drawing: a motif on the accent's tint over a faint ground shadow. */
export function emptyArt(kind: keyof typeof EMPTY_MOTIFS = 'sprout'): string {
  return `<svg viewBox="0 0 120 110" width="120" height="110" style="display:block"><ellipse cx="60" cy="96" rx="44" ry="8" fill="var(--we-role-text)" opacity=".06"/><circle cx="60" cy="62" r="42" fill="var(--we-role-accent-soft)"/>${EMPTY_MOTIFS[kind]}</svg>`;
}
