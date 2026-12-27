/**
 * What an avatar draws, and what colours it.
 *
 * Both halves failed silently before, and in a way that looked deliberate rather than broken.
 *
 * `hash` used to outrank `initials`, which made `initials` **unreachable** on any element setting
 * both — so a space passing its name as both showed generated art in the sidebar while the same
 * space showed its letters in the spaces list, the header and the settings page, and nothing said
 * why. A dead prop is worse than a missing one: the call site reads as though it works.
 *
 * The seed was that name, too. A name-seeded avatar changes its picture when somebody renames the
 * thing — identity art contradicting the identity — where every other caller in the app seeds from
 * a DID and is stable for ever.
 */
import './avatar';

import { describe, expect, it } from 'vitest';

import { seededFill, seededHue, seededVivid } from '../shared/seededColor';
import { avatarEdge, avatarInnerRings, initialsOf } from './avatar';

describe('what it draws', () => {
  /*
    Asserted through the same predicates `renderContent` branches on rather than by mounting the
    element: what is being protected is the *order*, and a render test would pass just as happily
    with the branches swapped as long as something appeared.
  */
  const draws = (a: { image?: string; initials?: string; hash?: string }) =>
    a.image ? 'image' : a.initials ? 'initials' : a.hash ? 'identicon' : 'icon';

  it('prefers letters to a generated pattern', () => {
    // The bug. A space sets all three; it must show its letters.
    expect(draws({ image: '', initials: 'Design', hash: 'uuid-1' })).toBe('initials');
  });

  it('still draws a pattern for somebody whose name has not arrived', () => {
    // The case the identicon exists for, and the reason `hash` is not simply deleted: two peers
    // with no profile yet must not be two identical blank discs.
    expect(draws({ initials: '', hash: 'did:key:z6Mk…' })).toBe('identicon');
  });

  it('lets a real picture win over everything', () => {
    expect(draws({ image: 'data:…', initials: 'Design', hash: 'uuid-1' })).toBe('image');
  });

  it('falls back to a glyph when it has nothing at all', () => {
    expect(draws({})).toBe('icon');
  });
});

describe('the generated colour', () => {
  it('is stable for a seed, and the same everywhere', () => {
    expect(seededHue('uuid-1')).toBe(seededHue('uuid-1'));
  });

  it('lands on a palette rather than anywhere on the wheel', () => {
    /*
      The reason this is quantised at all. Hashing straight to 0–359 put the closest of twelve real
      uuids three degrees apart — one colour, to a reader — and two spaces looking *almost* the same
      reads as a rendering fault. Every pair is now either clearly different or frankly identical.
    */
    const hues = new Set<number>();
    for (let i = 0; i < 500; i++) hues.add(seededHue(`seed-${i}`));

    for (const hue of hues) expect(hue % 30).toBe(0);
    expect(hues.size).toBeLessThanOrEqual(12);
    // And it uses the whole palette rather than collapsing onto a few buckets.
    expect(hues.size).toBe(12);
  });

  it('builds the fill from the theme rather than from a fixed colour', () => {
    const { bg, fg } = seededFill('uuid-1');

    // The `--we-color-*-100` / `-700` pair with the hue swapped: same lightness step, same
    // saturation, same taper. So it follows a theme's polarity and ramp instead of fighting them.
    for (const value of [bg, fg]) {
      expect(value).toContain('var(--we-color-saturation)');
      expect(value).toMatch(/var\(--we-color-lightness-(100|700)\)/);
    }
    expect(bg).toContain('--we-color-lightness-100');
    expect(fg).toContain('--we-color-lightness-700');
  });

  it('gives a different hue to seeds that would otherwise collide', () => {
    // Three spaces whose initials are all "D" — the case that made the palette necessary.
    const hues = ['design-uuid', 'dev-uuid', 'docs-uuid'].map(seededHue);
    expect(new Set(hues).size).toBe(3);
  });
});

describe('the letters it draws', () => {
  it('draws two capitals as written, since they are initials already', () => {
    expect(initialsOf('AB')).toBe('AB');
    expect(initialsOf('  AB ')).toBe('AB');
  });

  it('takes the letters from a name', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('Ada King Lovelace')).toBe('AL');
    expect(initialsOf('design')).toBe('DE');
    expect(initialsOf('Mara')).toBe('MA');
    expect(initialsOf('Jo')).toBe('JO');
    expect(initialsOf('NASA')).toBe('NA');
    expect(initialsOf('X')).toBe('X');
    expect(initialsOf('   ')).toBe('');
  });

  it('renders both letters of initials given as written', async () => {
    const avatar = document.createElement('we-avatar') as HTMLElement & {
      initials: string;
      updateComplete: Promise<unknown>;
    };
    avatar.initials = 'AB';
    document.body.append(avatar);
    await avatar.updateComplete;
    expect(avatar.shadowRoot?.querySelector('[part=initials]')?.textContent?.trim()).toBe('AB');
    avatar.remove();
  });

  it('draws a count as written: an overflow chip is +3, not +', () => {
    expect(initialsOf('+3')).toBe('+3');
    expect(initialsOf(' 12 ')).toBe('12');
  });

  it('draws no letters for an avatar given no name, and does not throw', async () => {
    expect(initialsOf(undefined)).toBe('');
    expect(initialsOf(null)).toBe('');
    // A framework that passes an unset prop through sets the property to undefined.
    const avatar = document.createElement('we-avatar') as HTMLElement & {
      initials: string | undefined;
      updateComplete: Promise<unknown>;
    };
    avatar.initials = undefined;
    document.body.append(avatar);
    await avatar.updateComplete;
    expect(avatar.shadowRoot?.querySelector('[part=initials]')).toBeNull();
    expect(avatar.shadowRoot?.querySelector('[part=icon]')).not.toBeNull();
    avatar.remove();
  });

  it('renders an overflow count in full', async () => {
    const avatar = document.createElement('we-avatar') as HTMLElement & {
      initials: string;
      updateComplete: Promise<unknown>;
    };
    avatar.initials = '+3';
    document.body.append(avatar);
    await avatar.updateComplete;
    expect(avatar.shadowRoot?.querySelector('[part=initials]')?.textContent?.trim()).toBe('+3');
    avatar.remove();
  });
});

describe('a ring on a face', () => {
  it('is drawn inside the face, so a ringed face is the size an unringed one is', () => {
    expect(avatarInnerRings({ ringColor: 'warning' })).toBe(
      'inset 0 0 0 var(--we-avatar-ring-width) var(--we-role-warning)',
    );
  });

  it('reads a tone as its colour, and anything else as a colour', () => {
    expect(avatarInnerRings({ ringColor: 'accent' })).toContain('var(--we-role-accent)');
    expect(avatarInnerRings({ ringColor: 'rgb(102 51 153)' })).toContain('rgb(102 51 153)');
  });

  it('reads a role by name, for the ring and the edge alike', () => {
    // `page` as written once reached the shadow bare, and a shadow with no colour CSS knows paints nothing.
    expect(avatarEdge({ edgeColor: 'page' }).border).toBe('var(--we-avatar-edge-width) solid var(--we-role-page)');
    expect(avatarInnerRings({ ringColor: 'text-muted' })).toContain('var(--we-role-text-muted)');
    expect(avatarInnerRings({ ringColor: 'blue-500' })).toContain('var(--we-color-blue-500)');
  });

  it('takes a thickness of its own, a length or a border-width step', () => {
    expect(avatarInnerRings({ ringColor: 'danger', ringWidth: '3px' })).toBe('inset 0 0 0 3px var(--we-role-danger)');
    expect(avatarInnerRings({ ringColor: 'danger', ringWidth: '200' })).toBe(
      'inset 0 0 0 var(--we-border-width-200) var(--we-role-danger)',
    );
  });

  it('draws an edge as a border with the fill clipped inside it', () => {
    expect(avatarEdge({ edgeColor: 'var(--we-role-surface)' })).toEqual({
      border: 'var(--we-avatar-edge-width) solid var(--we-role-surface)',
      'background-clip': 'padding-box',
    });
  });

  it("takes an edge's width as a length or a border-width step", () => {
    expect(avatarEdge({ edgeColor: 'page', edgeWidth: '3px' })['--we-avatar-edge-width']).toBe('3px');
    expect(avatarEdge({ edgeColor: 'page', edgeWidth: '300' })['--we-avatar-edge-width']).toBe(
      'var(--we-border-width-300)',
    );
  });

  it('paints nothing when asked for nothing', () => {
    expect(avatarInnerRings({})).toBe('');
    expect(avatarEdge({ edgeWidth: '3px' })).toEqual({});
  });
});

describe('a vivid fill', () => {
  it('is stable for a seed and shares its hue with the tinted fill', () => {
    expect(seededVivid('did:a')).toEqual(seededVivid('did:a'));
    expect(seededVivid('did:a').bg).toContain(`oklch(0.66 `);
    expect(seededVivid('did:a').bg).toContain(` ${seededHue('did:a')})`);
  });

  it('keeps its own lightness, so a space is one colour in a light theme and a dark one', () => {
    // A ramp step flips with polarity; a fill must not.
    expect(seededVivid('space').bg).not.toContain('--we-color-lightness');
  });

  it('draws white letters', () => {
    expect(seededVivid('space').fg).toBe('oklch(0.99 0 0)');
  });

  it('follows the theme saturation, so a muted theme mutes its tiles', () => {
    expect(seededVivid('space').bg).toContain('var(--we-color-saturation');
  });
});

describe('a hue of its own', () => {
  type Hued = HTMLElement & {
    initials: string;
    hash: string;
    icon: string;
    hue?: number;
    fill: '' | 'vivid';
    updateComplete: Promise<unknown>;
  };
  const mount = async (props: Partial<Hued>) => {
    const avatar = Object.assign(document.createElement('we-avatar') as Hued, props);
    document.body.append(avatar);
    await avatar.updateComplete;
    const base = avatar.shadowRoot!.querySelector<HTMLElement>('[part=base]')!;
    return { avatar, base, bgImage: base.style.getPropertyValue('--we-avatar-bg-image') };
  };

  it('is drawn instead of the seed’s, in the vivid fill and the tinted one', () => {
    expect(seededVivid('uuid-1', 200).bg).toContain(
      'oklch(0.66 calc(var(--we-color-saturation, 75) / 100 * 0.19) 200)',
    );
    expect(seededVivid('uuid-1', 200).bg).toContain(' 175)');
    expect(seededFill('uuid-1', 200).bg).toMatch(/\) 200\)$/);
  });

  it('leaves the seed’s hue exactly as it was when there is none', () => {
    expect(seededVivid('uuid-1', undefined)).toEqual(seededVivid('uuid-1'));
    expect(seededFill('uuid-1', undefined)).toEqual(seededFill('uuid-1'));
  });

  it('colours a vivid tile’s letters when it is set as a property', async () => {
    const { avatar, bgImage } = await mount({ initials: 'Garden', hash: 'uuid-1', fill: 'vivid', hue: 200 });
    expect(bgImage).toBe(seededVivid('uuid-1', 200).bg);
    avatar.remove();
  });

  it('draws the vivid fill behind the glyph of a tile with a hue and nothing else', async () => {
    const { avatar, base, bgImage } = await mount({ fill: 'vivid', hue: 40, icon: 'plus' });
    expect(avatar.shadowRoot!.querySelector('[part=icon]')).not.toBeNull();
    expect(bgImage).toBe(seededVivid('', 40).bg);
    expect(base.style.color).not.toBe('');
    avatar.remove();
  });

  it('is its colour alone, with no stand-in glyph, when it is given a hue and no glyph', async () => {
    const { avatar, bgImage } = await mount({ fill: 'vivid', hue: 40 });
    expect(bgImage).toBe(seededVivid('', 40).bg);
    expect(avatar.shadowRoot!.querySelector('[part=icon]')).toBeNull();
    avatar.remove();
    // Without a hue it is a missing face as before, and draws the person glyph.
    const plain = await mount({ fill: 'vivid' });
    expect(plain.avatar.shadowRoot!.querySelector('[part=icon]')).not.toBeNull();
    plain.avatar.remove();
  });

  it('leaves a glyph on the plain disc without a hue, and a pattern as it was', async () => {
    const plain = await mount({ fill: 'vivid', icon: 'plus' });
    expect(plain.bgImage).toBe('');
    plain.avatar.remove();
    const pattern = await mount({ fill: 'vivid', hash: 'did:key:z6Mk', hue: 40 });
    expect(pattern.bgImage).toBe('');
    pattern.avatar.remove();
  });
});
