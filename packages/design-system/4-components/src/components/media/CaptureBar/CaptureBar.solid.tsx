import { children, createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';

export type * from './CaptureBar.types';
import type { CaptureBarKind, CaptureBarProps } from './CaptureBar.types';
import { GESTURE_DEFAULTS, type GestureEffect, type GestureEvent, IDLE, step } from './gesture';

const ALL: CaptureBarKind[] = ['text', 'voice', 'video', 'photo', 'file'];

/** `m:ss`, rounded up while counting down so the last second reads 0:01 rather than 0:00. */
export function clock(ms: number, up = false): string {
  const s = Math.max(0, up ? Math.ceil(ms / 1000) : Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * One bar to put something in, like a message: a paperclip, a field and a button.
 *
 * Hold the button to speak and let go to send; flick up while holding to lock, then send with the
 * arrow or Cancel; slide left while holding to cancel. Tap it to film. Type, and it becomes the arrow
 * that sends the words. From the keyboard the button records hands-free and Enter sends.
 *
 * Code rather than a fragment because it owns what a template cannot: the press, its timing and its
 * travel, the hidden file inputs, and the keyboard rising under it. It records nothing itself — it
 * says what happened (`onVoiceStart`, `onVoiceSend`, `onFiles`…) and draws what it is told
 * (`recording`, `elapsedMs`, `levels`), so the recorder can be anything: the capture module's store,
 * or a template's own.
 */
export function CaptureBar(props: CaptureBarProps) {
  const [gesture, setGesture] = createSignal(IDLE);
  const [words, setWords] = createSignal('');
  const [lift, setLift] = createSignal(0);
  let field: HTMLTextAreaElement | undefined;
  let camera: HTMLInputElement | undefined;
  let clip: HTMLInputElement | undefined;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let root: HTMLDivElement | undefined;

  const lead = children(() => props.children);
  const kinds = () => props.kinds ?? ALL;
  const takes = (k: CaptureBarKind) => kinds().includes(k);
  const voice = () => takes('voice');
  const film = () => takes('video');
  const text = () => takes('text');
  const accept = () => {
    if (takes('file')) return undefined;
    const types = [takes('photo') && 'image/*', film() && 'video/*', voice() && 'audio/*'].filter(Boolean);
    return types.length ? types.join(',') : undefined;
  };
  const clipShown = () => takes('photo') || takes('file');
  const options = () => ({ ...GESTURE_DEFAULTS, holdMs: props.holdMs ?? GESTURE_DEFAULTS.holdMs });

  const recording = () => Boolean(props.recording) || gesture().phase === 'holding' || gesture().phase === 'locked';
  const locked = () => Boolean(props.locked) || gesture().phase === 'locked';
  const typed = () => words().trim().length > 0;
  const elapsed = () => props.elapsedMs ?? 0;
  const sweep = () => (props.momentMs ? (elapsed() % props.momentMs) / props.momentMs : 0);

  const say = (effect: GestureEffect) => {
    if (effect === 'start') props.onVoiceStart?.();
    else if (effect === 'lock') props.onVoiceLock?.();
    else if (effect === 'send') props.onVoiceSend?.();
    else if (effect === 'cancel') props.onVoiceCancel?.();
    else if (effect === 'tap' && film()) camera?.click();
  };
  const dispatch = (event: GestureEvent) => {
    const next = step(gesture(), event, options());
    setGesture(next.state);
    next.effects.forEach(say);
  };

  /*
    Send or cancel the running recording. Through the gesture when the gesture began it; directly when
    the recorder was started some other way (locked from the template, a recording restored), since the
    gesture then has nothing to end.
  */
  const finish = (how: 'send' | 'cancel') => {
    const phase = gesture().phase;
    if (phase === 'holding' || phase === 'locked') return dispatch({ type: how });
    setGesture(IDLE);
    if (how === 'send') props.onVoiceSend?.();
    else props.onVoiceCancel?.();
  };

  // The recorder stopped by itself — its length reached, the microphone refused: the gesture ends too.
  createEffect(
    on(
      () => Boolean(props.recording),
      (now, before) => {
        if (before && !now) dispatch({ type: 'reset' });
      },
    ),
  );
  // A length: the bar says send once when it is reached, for a recorder that does not stop by itself.
  let sentAtLength = false;
  createEffect(() => {
    if (!props.recording) sentAtLength = false;
    else if (props.maxMs && elapsed() >= props.maxMs && !sentAtLength) {
      sentAtLength = true;
      finish('send');
    }
  });

  // Rising with the on-screen keyboard: the visual viewport is what is left above it.
  onMount(() => {
    const vv = (globalThis as { visualViewport?: VisualViewport }).visualViewport;
    if (!vv) return;
    const measure = () => {
      if (props.followKeyboard === false) return setLift(0);
      setLift(Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop))));
    };
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    onCleanup(() => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    });
  });
  onCleanup(() => clearTimeout(holdTimer));

  // Grow the field with what is typed, to a point.
  createEffect(() => {
    words();
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  });

  // ── The button ──────────────────────────────────────────────────────

  const down = (e: PointerEvent) => {
    if (props.disabled || typed() || recording() || e.button > 0) return;
    e.preventDefault();
    // A bar that films but does not take voice: any press films.
    if (!voice()) {
      if (film()) camera?.click();
      return;
    }
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const t = performance.now();
    dispatch({ type: 'down', x: e.clientX, y: e.clientY, t });
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => dispatch({ type: 'held', t: performance.now() }), options().holdMs);
  };
  const move = (e: PointerEvent) => dispatch({ type: 'move', x: e.clientX, y: e.clientY });
  const up = () => {
    clearTimeout(holdTimer);
    dispatch({ type: 'up' });
  };
  // A click with no pointer behind it is the keyboard: hands-free, on and off.
  const clicked = (e: MouseEvent) => {
    if (e.detail !== 0 || props.disabled) return;
    if (typed()) return sendWords();
    if (voice()) {
      dispatch({ type: 'key' });
      // The button just pressed is gone — the arrow stands in its place. Keep the keyboard on it.
      queueMicrotask(() => root?.querySelector<HTMLElement>('.we-capture-bar__go--send')?.focus());
    } else if (film()) camera?.click();
  };

  const sendWords = () => {
    const value = words().trim();
    if (!value || props.disabled) return;
    props.onWords?.({ text: value });
    setWords('');
    field?.focus();
  };
  const fieldKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendWords();
    }
  };
  // Enter anywhere on a hands-free recording sends it; Escape cancels it.
  const barKey = (e: KeyboardEvent) => {
    // A button answers its own Enter: the arrow sends, Cancel cancels.
    if (!recording() || (e.target as Element).closest?.('button')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      finish('send');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish('cancel');
    }
  };

  const chosen = (input: HTMLInputElement, kind: 'video' | 'file') => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length) props.onFiles?.({ files, kind });
  };

  const buttonLabel = () => {
    if (recording()) return locked() ? 'Send recording' : 'Recording; let go to send';
    if (voice() && film()) return 'Hold to speak, tap to film';
    if (voice()) return 'Hold to speak';
    return 'Film';
  };
  const hint = () => {
    const parts: string[] = [];
    if (voice()) parts.push(props.maxMs ? `Hold to speak, up to ${clock(props.maxMs)}` : 'Hold to speak');
    if (film()) parts.push(voice() ? 'tap to film' : 'Tap to film');
    if (!parts.length && clipShown()) parts.push('Attach a photo or a file');
    return parts.join(' · ');
  };

  return (
    <div
      ref={root}
      class={`we-capture-bar ${props.class ?? ''}`}
      classList={{ 'we-capture-bar--recording': recording(), 'we-capture-bar--locked': locked() }}
      style={{ ...props.styles, '--we-capture-lift': `${lift()}px`, '--we-capture-sweep': String(sweep()) }}
      role="group"
      aria-label={props.label ?? 'Write or record'}
      onKeyDown={barKey}
    >
      <Show when={props.notice}>
        <p class="we-capture-bar__notice" role="status">
          {props.notice}
        </p>
      </Show>
      <div class="we-capture-bar__row">
        <Show
          when={recording()}
          fallback={
            <>
              <Show when={lead.toArray().length > 0}>
                <div class="we-capture-bar__lead">{lead()}</div>
              </Show>
              <Show when={clipShown()}>
                <button
                  type="button"
                  class="we-capture-bar__clip"
                  aria-label="Attach a photo or a file"
                  disabled={props.disabled}
                  onClick={() => clip?.click()}
                >
                  <we-icon name="paperclip" size="22px" />
                </button>
              </Show>
              <Show when={text()} fallback={<p class="we-capture-bar__hint">{hint()}</p>}>
                <textarea
                  ref={field}
                  class="we-capture-bar__field"
                  rows="1"
                  aria-label={props.label ?? 'Write or record'}
                  placeholder={props.placeholder ?? 'Write, or hold to speak'}
                  value={words()}
                  disabled={props.disabled}
                  onInput={(e) => setWords(e.currentTarget.value)}
                  onKeyDown={fieldKey}
                />
              </Show>
            </>
          }
        >
          <div class="we-capture-bar__live" aria-live="polite">
            <span class="we-capture-bar__dot" aria-hidden="true" />
            <span class="we-capture-bar__time">
              {props.maxMs ? `${clock(props.maxMs - elapsed(), true)} left` : clock(elapsed())}
            </span>
            <span class="we-capture-bar__wave" aria-hidden="true">
              <For each={props.levels ?? []}>{(l) => <i style={{ height: `${Math.max(8, l * 100)}%` }} />}</For>
            </span>
            <Show
              when={locked()}
              fallback={
                <span class="we-capture-bar__slide" style={{ opacity: 1 - gesture().leave * 0.6 }}>
                  {gesture().leave > 0.3 ? 'Release to cancel' : '‹ Slide to cancel'}
                </span>
              }
            >
              <button type="button" class="we-capture-bar__cancel" onClick={() => finish('cancel')}>
                Cancel
              </button>
            </Show>
          </div>
        </Show>

        <Show
          when={(typed() && !recording()) || (recording() && locked())}
          fallback={
            <Show when={voice() || film()}>
              <Show when={recording() && !locked()}>
                <span
                  class="we-capture-bar__lock"
                  aria-hidden="true"
                  style={{
                    transform: `translateY(${-gesture().rise * 1.25}rem)`,
                    opacity: 0.55 + gesture().rise * 0.45,
                  }}
                >
                  <we-icon name="lock-simple" size="18px" />
                  <we-icon name="caret-up" size="14px" />
                </span>
              </Show>
              <button
                type="button"
                class="we-capture-bar__go"
                classList={{ 'we-capture-bar__go--held': recording() }}
                style={recording() ? { transform: `translateX(${-gesture().leave * 40}px) scale(1.35)` } : undefined}
                aria-label={buttonLabel()}
                title={buttonLabel()}
                disabled={props.disabled}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
                onClick={clicked}
                onContextMenu={(e) => e.preventDefault()}
              >
                <Show when={props.momentMs && recording()}>
                  <span class="we-capture-bar__sweep" aria-hidden="true" />
                </Show>
                <we-icon name={voice() ? 'microphone' : 'video-camera'} size="22px" />
              </button>
            </Show>
          }
        >
          <button
            type="button"
            class="we-capture-bar__go we-capture-bar__go--send"
            aria-label="Send"
            disabled={props.disabled}
            onClick={() => (recording() ? finish('send') : sendWords())}
          >
            <we-icon name="paper-plane-right" size="20px" />
          </button>
        </Show>
      </div>
      <input
        ref={camera}
        class="we-capture-bar__input"
        type="file"
        accept="video/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => chosen(e.currentTarget, 'video')}
      />
      <input
        ref={clip}
        class="we-capture-bar__input"
        type="file"
        accept={accept()}
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => chosen(e.currentTarget, 'file')}
      />
    </div>
  );
}
