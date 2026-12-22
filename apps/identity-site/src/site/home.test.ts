import { readFileSync } from 'node:fs';

import { beforeEach, describe, expect, it } from 'vitest';

import type { LinkedKey } from '../browserKey';
import type { SealedMaster } from '../masterVault';
import { showHome } from './home';

const APPS = { 'https://app.test': 'Coasys' };
const holds = (sealed?: { scid: string }, linked?: { scid: string }) => ({
  master: { load: async () => sealed as SealedMaster | undefined },
  linked: { load: async () => linked as LinkedKey | undefined },
});
const shown = () =>
  [...document.querySelectorAll<HTMLElement>('[data-for]')].filter((e) => !e.hidden).map((e) => e.dataset.for);

describe('the home page', () => {
  beforeEach(() => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(...page.body.childNodes);
    delete document.documentElement.dataset.who;
  });

  it('is the visitor page when this browser holds no identity', async () => {
    expect(await showHome(holds(), APPS)).toBe('visitor');
    expect(shown()).toEqual(['visitor']);
    expect(document.documentElement.dataset.who).toBe('visitor');
  });

  it('is the person’s own page, with their ID and their apps, when this browser holds their key', async () => {
    expect(await showHome(holds({ scid: 'did:scid:coasys:1:QmMine' }), APPS)).toBe('own');
    expect(shown()).toEqual(['own']);
    expect(document.getElementById('own-did')?.textContent).toBe('did:scid:coasys:1:QmMine');
    expect(document.querySelector('#own-apps a')?.getAttribute('href')).toBe('https://app.test');
    expect(document.querySelector('#own-apps a')?.textContent).toBe('Open Coasys');
  });

  it('is the person’s own page in a linked browser too, which holds only a key of its own', async () => {
    expect(await showHome(holds(undefined, { scid: 'QmLinked' }), APPS)).toBe('own');
    expect(document.getElementById('own-did')?.textContent).toBe('QmLinked');
    expect(document.querySelector('a[href="/link"]')).not.toBeNull();
    expect(document.querySelector('a[href="/d"]')).toBeNull();
  });

  it('is the visitor page when the browser cannot answer', async () => {
    const broken = { load: () => Promise.reject(new Error('no storage')) };
    expect(await showHome({ master: broken, linked: broken }, APPS)).toBe('visitor');
    expect(shown()).toEqual(['visitor']);
  });
});
