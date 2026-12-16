/**
 * What the bar promises a template: the right controls for the kinds it takes, words sent on Enter,
 * a hold that says start and send, a keyboard press that records hands-free, and a length it stops at.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaptureBar } from './CaptureBar.solid';
import type { CaptureBarProps } from './CaptureBar.types';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
  vi.useRealTimers();
});

function mount(props: CaptureBarProps) {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <CaptureBar {...props} />, host);
  const q = <T extends Element>(s: string) => host!.querySelector<T>(s);
  return { q, host };
}

const pointer = (type: string, x = 100, y = 100) =>
  new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 });

describe('CaptureBar', () => {
  it('draws a paperclip, a field and a button by default', () => {
    const { q } = mount({});
    expect(q('.we-capture-bar__clip')).not.toBeNull();
    expect(q<HTMLTextAreaElement>('textarea')!.placeholder).toBe('Write, or hold to speak');
    expect(q('.we-capture-bar__go')!.getAttribute('aria-label')).toBe('Hold to speak, tap to film');
  });

  it('a comment box that takes only words has no paperclip and no recorder', () => {
    const { q } = mount({ kinds: ['text'], placeholder: 'Add a comment' });
    expect(q('.we-capture-bar__clip')).toBeNull();
    expect(q('.we-capture-bar__go')).toBeNull();
    expect(q<HTMLTextAreaElement>('textarea')!.placeholder).toBe('Add a comment');
  });

  it('a bar without words says what the button does, and its length', () => {
    const { q } = mount({ kinds: ['voice', 'video'], maxMs: 90_000 });
    expect(q('textarea')).toBeNull();
    expect(q('.we-capture-bar__hint')!.textContent).toBe('Hold to speak, up to 1:30 · tap to film');
  });

  it('typing turns the button into the arrow, and Enter sends the words', () => {
    const onWords = vi.fn();
    const { q } = mount({ onWords });
    const field = q<HTMLTextAreaElement>('textarea')!;
    field.value = 'hello';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(q('.we-capture-bar__go--send')).not.toBeNull();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onWords).toHaveBeenCalledWith({ text: 'hello' });
    expect(q('.we-capture-bar__go--send')).toBeNull();
  });

  it('Shift+Enter is a new line, not a send', () => {
    const onWords = vi.fn();
    const { q } = mount({ onWords });
    const field = q<HTMLTextAreaElement>('textarea')!;
    field.value = 'two';
    field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    expect(onWords).not.toHaveBeenCalled();
  });

  it('a hold says start, and letting go says send', () => {
    vi.useFakeTimers();
    const onVoiceStart = vi.fn();
    const onVoiceSend = vi.fn();
    const { q } = mount({ onVoiceStart, onVoiceSend, holdMs: 200 });
    const button = q('.we-capture-bar__go')!;
    button.dispatchEvent(pointer('pointerdown'));
    vi.advanceTimersByTime(250);
    expect(onVoiceStart).toHaveBeenCalledOnce();
    // The bar draws a recording as soon as the hold begins, before the recorder answers.
    expect(q('.we-capture-bar__live')).not.toBeNull();
    button.dispatchEvent(pointer('pointerup'));
    expect(onVoiceSend).toHaveBeenCalledOnce();
  });

  it('a tap opens the camera to film', () => {
    vi.useFakeTimers();
    const { q } = mount({});
    const camera = q<HTMLInputElement>('input[capture]')!;
    const click = vi.spyOn(camera, 'click').mockImplementation(() => {});
    const button = q('.we-capture-bar__go')!;
    button.dispatchEvent(pointer('pointerdown'));
    vi.advanceTimersByTime(50);
    button.dispatchEvent(pointer('pointerup'));
    expect(click).toHaveBeenCalledOnce();
    expect(camera.accept).toBe('video/*');
  });

  it('from the keyboard the button records hands-free, and Enter sends it', () => {
    const onVoiceStart = vi.fn();
    const onVoiceLock = vi.fn();
    const onVoiceSend = vi.fn();
    const { q } = mount({ onVoiceStart, onVoiceLock, onVoiceSend });
    q('.we-capture-bar__go')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(onVoiceStart).toHaveBeenCalledOnce();
    expect(onVoiceLock).toHaveBeenCalledOnce();
    expect(q('.we-capture-bar__cancel')).not.toBeNull();
    q('.we-capture-bar__live')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onVoiceSend).toHaveBeenCalledOnce();
  });

  it('says send when a recording reaches its length, and counts down to it', () => {
    const onVoiceSend = vi.fn();
    const [elapsed, setElapsed] = createSignal(80_000);
    host = document.createElement('div');
    document.body.append(host);
    dispose = render(
      () => <CaptureBar recording locked elapsedMs={elapsed()} maxMs={90_000} onVoiceSend={onVoiceSend} />,
      host,
    );
    expect(host.querySelector('.we-capture-bar__time')!.textContent).toBe('0:10 left');
    setElapsed(90_000);
    expect(onVoiceSend).toHaveBeenCalledOnce();
  });

  it('draws a leading control the template gives it, and hides it while recording', () => {
    const [recording, setRecording] = createSignal(false);
    host = document.createElement('div');
    document.body.append(host);
    dispose = render(
      () => (
        <CaptureBar recording={recording()}>
          <button class="ask">Ask</button>
        </CaptureBar>
      ),
      host,
    );
    expect(host.querySelector('.we-capture-bar__lead .ask')).not.toBeNull();
    setRecording(true);
    expect(host.querySelector('.ask')).toBeNull();
  });

  it('the paperclip hands on what was chosen, as files', () => {
    const onFiles = vi.fn();
    const { q } = mount({ onFiles, kinds: ['photo'] });
    const clip = q<HTMLInputElement>('input[multiple]')!;
    expect(clip.accept).toBe('image/*');
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(clip, 'files', { value: [file], configurable: true });
    clip.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onFiles).toHaveBeenCalledWith({ files: [file], kind: 'file' });
  });
});

describe('CaptureBar theming', () => {
  it("reads a theme's components['capture-bar'] ahead of its own frame", () => {
    const css = readFileSync(join(process.cwd(), 'src/components/media/CaptureBar/CaptureBar.scss'), 'utf8');
    for (const key of ['border', 'border-width', 'radius', 'fill'])
      expect(css).toContain(`var(--we-theme-capture-bar-${key},`);
  });
});
