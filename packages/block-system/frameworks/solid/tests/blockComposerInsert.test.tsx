/**
 * A block added from outside the composer — a button beside it — lands in what is written, so it is
 * saved with the words as one composition.
 */
import type { ContentDocument } from '@we/block-shared';
import { render } from 'solid-js/web';
import { describe, expect, it, vi } from 'vitest';

import { BlockComposer } from '../src';

type Api = { save: () => void; insert: (type: string, props?: Record<string, unknown>) => void };

async function mount(placeholder?: string) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let api: Api | undefined;
  const saved: ContentDocument[] = [];
  const dirty = vi.fn();
  const dispose = render(
    () => (
      <BlockComposer
        handles={false}
        placeholder={placeholder}
        autoFocus={false}
        onReady={(a) => (api = a)}
        onSave={(doc) => saved.push(doc)}
        onDirtyChange={dirty}
      />
    ),
    host,
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { host, dispose, api: () => api!, saved, dirty };
}

describe('BlockComposer — insert', () => {
  it('adds a block of a registered type at the end, saved with the rest', async () => {
    const { dispose, api, saved, dirty } = await mount();
    api().insert('link', { url: 'https://example.org' });
    api().save();
    expect(saved).toHaveLength(1);
    const link = saved[0].blocks.find((b) => b._type === 'link');
    expect(link).toMatchObject({ url: 'https://example.org' });
    // After what was written, never in place of it.
    expect(saved[0].blocks[saved[0].blocks.length - 1]).toBe(link);
    expect(dirty).toHaveBeenLastCalledWith(true);
    dispose();
  });

  it('adds nothing for a type the registry does not know', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { dispose, api, saved } = await mount();
    api().insert('nonsense');
    api().save();
    expect(saved[0].blocks.some((b) => b._type === 'nonsense')).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('nonsense'));
    warn.mockRestore();
    dispose();
  });

  it('says what it asks for while untouched, and gives way once something is added', async () => {
    const { host, dispose, api } = await mount('Share something…');
    const lead = () => host.querySelector('.we-block-placeholder-lead');
    expect(lead()?.getAttribute('data-placeholder')).toBe('Share something…');
    api().insert('link', { url: 'https://example.org' });
    expect(lead()).toBeNull();
    dispose();
  });
});
