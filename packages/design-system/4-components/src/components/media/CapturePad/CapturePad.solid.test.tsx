/** What a pad promises: the bar's gestures on a mark of any size, and a press that always does something. */
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CapturePad } from './CapturePad.solid';
import type { CapturePadProps } from './CapturePad.types';

let dispose: (() => void) | undefined;
let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  host.remove();
  vi.useRealTimers();
});

function mount(props: CapturePadProps = {}) {
  const said: string[] = [];
  const [recording, setRecording] = createSignal(false);
  dispose = render(
    () => (
      <CapturePad
        onVoiceStart={() => said.push('start')}
        onVoiceLock={() => said.push('lock')}
        onVoiceSend={() => said.push('send')}
        onVoiceCancel={() => said.push('cancel')}
        recording={recording()}
        {...props}
      >
        <span class="mark">●</span>
      </CapturePad>
    ),
    host,
  );
  const pad = host.querySelector<HTMLButtonElement>('.we-capture-pad')!;
  const input = host.querySelector<HTMLInputElement>('input')!;
  const opened = vi.spyOn(input, 'click').mockImplementation(() => {});
  const fire = (type: string, x = 100, y = 100) =>
    pad.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
  const press = (ms: number) => {
    fire('pointerdown');
    vi.advanceTimersByTime(ms);
    fire('pointerup');
  };
  return { said, setRecording, pad, input, opened, fire, press };
}

describe('CapturePad', () => {
  it('draws what it is given, and says what a press does', () => {
    const { pad } = mount();
    expect(pad.querySelector('.mark')).not.toBeNull();
    expect(pad.getAttribute('aria-label')).toBe('Hold to speak, tap to film');
  });

  it('a hold starts a recording and letting go sends it', () => {
    const { said, press, opened } = mount();
    press(400);
    expect(said).toEqual(['start', 'send']);
    expect(opened).not.toHaveBeenCalled();
  });

  it('sliding left while holding keeps nothing', () => {
    const { said, fire } = mount();
    fire('pointerdown');
    vi.advanceTimersByTime(400);
    fire('pointermove', -60);
    fire('pointerup', -60);
    expect(said).toEqual(['start', 'cancel']);
  });

  it.each([
    ['video', 'video/*', true],
    ['photo', 'image/*', true],
    ['file', null, false],
  ] as const)('a tap takes a %s', (kind, accept, camera) => {
    const { press, input, opened, said } = mount({ kinds: ['voice', kind] });
    press(50);
    expect(opened).toHaveBeenCalledOnce();
    expect(input.getAttribute('accept')).toBe(accept);
    expect(input.hasAttribute('capture')).toBe(camera);
    expect(said).toEqual([]);
  });

  it('without voice a long press still opens the camera', () => {
    const { press, opened, said } = mount({ kinds: ['photo'] });
    press(900);
    expect(opened).toHaveBeenCalledOnce();
    expect(said).toEqual([]);
  });

  it('with only voice a tap records hands-free, and the next press sends it', () => {
    const { said, press, setRecording } = mount({ kinds: ['voice'] });
    press(50);
    expect(said).toEqual(['start', 'lock']);
    setRecording(true);
    press(50);
    expect(said).toEqual(['start', 'lock', 'send']);
  });

  it('sends a recording that something else started', () => {
    const { said, press, setRecording, opened } = mount();
    setRecording(true);
    press(50);
    expect(said).toEqual(['send']);
    expect(opened).not.toHaveBeenCalled();
  });

  it('takes a new press after a recording ended some other way', () => {
    const { said, press, setRecording } = mount({ kinds: ['voice'] });
    press(50);
    setRecording(true);
    setRecording(false);
    press(400);
    expect(said).toEqual(['start', 'lock', 'start', 'send']);
  });

  it('a press the browser takes away opens nothing and sends nothing', () => {
    const { said, fire, opened } = mount();
    fire('pointerdown');
    fire('pointercancel');
    expect(opened).not.toHaveBeenCalled();
    fire('pointerdown');
    vi.advanceTimersByTime(400);
    fire('pointercancel');
    expect(said).toEqual(['start', 'cancel']);
  });

  it('from the keyboard it records hands-free', () => {
    const { said, pad } = mount();
    pad.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(said).toEqual(['start', 'lock']);
  });

  it('hands on the files with what they were taken as', () => {
    const onFiles = vi.fn();
    const { input } = mount({ kinds: ['photo'], onFiles });
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onFiles).toHaveBeenCalledWith({ files: [file], kind: 'photo' });
  });
});
