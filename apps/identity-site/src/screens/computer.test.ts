import { describe, expect, it } from 'vitest';

import { Stage } from '../look/parts.ts';
import { qrSvg } from '../qr.ts';
import { LINK_ROUTE, showComputerGuidance } from './computer.ts';

describe('qrSvg', () => {
  it('draws a square code with a quiet zone, dark on white', () => {
    const svg = qrSvg('https://coasys.id/create');
    const size = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)?.[1]);
    // The smallest QR version is 21 cells wide; the quiet zone adds four on each side.
    expect(size).toBeGreaterThanOrEqual(21 + 8);
    expect((size - 8 - 21) % 4).toBe(0);
    expect(svg).toContain('fill="#fff"');
    expect(svg).toContain('fill="#000"');
  });

  it('draws different codes for different text', () => {
    expect(qrSvg('https://coasys.id/create')).not.toBe(qrSvg('https://coasys.id/restore'));
  });
});

describe('showComputerGuidance', () => {
  it('tells a computer to open the page on a phone, with the address as a QR code', () => {
    const root = document.createElement('main');
    showComputerGuidance(new Stage(root), 'https://coasys.id/');
    expect(root.querySelector('h1')?.textContent).toBe('Do this on your phone');
    const image = root.querySelector('img');
    expect(image?.src.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    expect(image?.alt).toContain('https://coasys.id/');
    expect(root.querySelector('.address')?.textContent).toBe('coasys.id/');
  });

  it('offers Link this computer, which leads to the link route', () => {
    const root = document.createElement('main');
    showComputerGuidance(new Stage(root), 'https://coasys.id/');
    const link = root.querySelector('a');
    expect(link?.textContent).toBe('Link this computer');
    expect(link?.getAttribute('href')).toBe(LINK_ROUTE);
  });

  it('offers no create or restore, and makes no promise about where the key stays', () => {
    const root = document.createElement('main');
    showComputerGuidance(new Stage(root), 'https://coasys.id/');
    expect(root.querySelector('button')).toBeNull();
    expect(root.textContent).not.toMatch(/never/i);
  });
});
