import type { JSX } from 'solid-js';

/** What a pad may take. Voice is held; the first of the others is what a tap does. */
export type CapturePadKind = 'voice' | 'video' | 'photo' | 'file';

/** What a pad's `onFiles` says: the files chosen, and what they were taken as. */
export interface CapturePadFiles {
  files: File[];
  kind: 'video' | 'photo' | 'file';
}

export interface CapturePadProps {
  /** What the pad looks like: a mark, an icon, words. The whole of it is pressed. */
  children?: JSX.Element;
  /**
   * What the pad takes. Default `['voice', 'video']`. With `voice` a hold speaks; a tap does the
   * first of `video`, `photo` and `file`, or records hands-free when there is none of them.
   */
  kinds?: CapturePadKind[];
  /** What the pad is, for somebody who cannot see it. Default says what a press does. */
  label?: string;
  /** Whether a recording is running — the recorder's. A press then sends it. */
  recording?: boolean;
  /** How long a press must last to start recording. Default 260 ms. */
  holdMs?: number;
  disabled?: boolean;

  /** A hold began, or a hands-free recording was asked for: start recording. */
  onVoiceStart?: () => void;
  /** The recording is hands-free: the thumb flicked up, or it began from a tap or the keyboard. */
  onVoiceLock?: () => void;
  /** Let go, or pressed again: send the recording. */
  onVoiceSend?: () => void;
  /** Slid left and let go: keep nothing. */
  onVoiceCancel?: () => void;
  /** Files were chosen, or a film or a photo taken. */
  onFiles?: (files: CapturePadFiles) => void;

  class?: string;
  styles?: Record<string, string | number>;
}
