import { createEffect, createSignal, on, onCleanup } from 'solid-js';

export type * from './CapturePad.types';
import { GESTURE_DEFAULTS, type GestureEffect, type GestureEvent, IDLE, step } from '../CaptureBar/gesture';
import type { CapturePadKind, CapturePadProps } from './CapturePad.types';

type Taken = Exclude<CapturePadKind, 'voice'>;

const ACCEPT: Record<Taken, string | undefined> = { video: 'video/*', photo: 'image/*', file: undefined };
const TAP_WORDS: Record<Taken, string> = { video: 'film', photo: 'take a photo', file: 'choose a file' };

/**
 * A capture bar's button at any size, drawn by the template: a large mark to hold and speak, or to
 * tap for a film, a photo or a file.
 *
 * Code rather than a fragment for the reason `CaptureBar` is: it owns the press and its timing, and
 * the hidden file input. The gestures are the bar's own, so the two behave alike side by side, and
 * like the bar it records nothing: it says what happened.
 */
export function CapturePad(props: CapturePadProps) {
  const [gesture, setGesture] = createSignal(IDLE);
  let input: HTMLInputElement | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** The press began on a recording that was already running, so letting go sends it. */
  let ending = false;

  const kinds = (): CapturePadKind[] => props.kinds ?? ['voice', 'video'];
  const voice = () => kinds().includes('voice');
  const taps = () => kinds().find((k): k is Taken => k !== 'voice');
  const recording = () => Boolean(props.recording) || gesture().phase === 'holding' || gesture().phase === 'locked';

  const say = (effect: GestureEffect) => {
    if (effect === 'start') props.onVoiceStart?.();
    else if (effect === 'lock') props.onVoiceLock?.();
    else if (effect === 'send') props.onVoiceSend?.();
    else if (effect === 'cancel') props.onVoiceCancel?.();
    else if (taps()) input?.click();
    // Only voice, and the press was too short to be a hold: hands-free, rather than nothing at all.
    else dispatch({ type: 'key' });
  };
  const dispatch = (event: GestureEvent) => {
    const next = step(gesture(), event, { ...GESTURE_DEFAULTS, holdMs: props.holdMs ?? GESTURE_DEFAULTS.holdMs });
    setGesture(next.state);
    next.effects.forEach(say);
  };
  // Through the gesture when it began the recording; directly when the bar or the template did.
  const send = () => {
    if (gesture().phase === 'locked') dispatch({ type: 'send' });
    else props.onVoiceSend?.();
  };

  // The recorder stopped some other way — sent from the bar, its length reached: the gesture ends too.
  createEffect(
    on(
      () => Boolean(props.recording),
      (now, before) => {
        if (before && !now) dispatch({ type: 'reset' });
      },
    ),
  );
  onCleanup(() => clearTimeout(holdTimer));

  const down = (e: PointerEvent) => {
    if (props.disabled || e.button > 0) return;
    ending = recording();
    if (ending) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    dispatch({ type: 'down', x: e.clientX, y: e.clientY, t: performance.now() });
    if (!voice()) return;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(
      () => dispatch({ type: 'held', t: performance.now() }),
      props.holdMs ?? GESTURE_DEFAULTS.holdMs,
    );
  };
  const up = () => {
    clearTimeout(holdTimer);
    if (ending) {
      ending = false;
      if (recording()) send();
      return;
    }
    dispatch({ type: 'up' });
  };
  // The browser took the press for itself (a scroll, a call): no tap, and nothing half-said is sent.
  const lost = () => {
    clearTimeout(holdTimer);
    ending = false;
    if (gesture().phase !== 'locked') dispatch({ type: 'cancel' });
  };
  // A click with no pointer behind it is the keyboard.
  const clicked = (e: MouseEvent) => {
    if (e.detail !== 0 || props.disabled) return;
    if (recording()) send();
    else if (voice()) dispatch({ type: 'key' });
    else input?.click();
  };

  const label = () => {
    if (recording()) return 'Send recording';
    if (props.label) return props.label;
    const tap = taps();
    if (!voice()) return tap ? TAP_WORDS[tap].replace(/^./, (c) => c.toUpperCase()) : 'Record';
    return tap ? `Hold to speak, tap to ${TAP_WORDS[tap]}` : 'Hold to speak, or tap to start';
  };

  return (
    <>
      <button
        type="button"
        class={`we-capture-pad ${props.class ?? ''}`}
        classList={{ 'we-capture-pad--recording': recording() }}
        style={props.styles}
        aria-label={label()}
        title={label()}
        disabled={props.disabled}
        onPointerDown={down}
        onPointerMove={(e) => dispatch({ type: 'move', x: e.clientX, y: e.clientY })}
        onPointerUp={up}
        onPointerCancel={lost}
        onClick={clicked}
        onContextMenu={(e) => e.preventDefault()}
      >
        {props.children}
      </button>
      <input
        ref={input}
        hidden
        type="file"
        accept={ACCEPT[taps() ?? 'file']}
        // A film or a photo is taken with the camera where there is one; a file is picked.
        {...(taps() === 'file' ? {} : { capture: 'environment' as const })}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          const kind = taps();
          e.currentTarget.value = '';
          if (files.length && kind) props.onFiles?.({ files, kind });
        }}
      />
    </>
  );
}
