import type { JSX } from 'solid-js';

/** What a bar may take: words typed, voice held, a film, a photo, any other file. */
export type CaptureBarKind = 'text' | 'voice' | 'video' | 'photo' | 'file';

/** What a bar's `onFiles` says: the files chosen, and what they were taken as. */
export interface CaptureBarFiles {
  files: File[];
  /** `video` from the button's tap (the camera, filming); `file` from the paperclip, whatever was chosen. */
  kind: 'video' | 'file';
}

/** What a bar's `onWords` says. */
export interface CaptureBarWords {
  text: string;
}

export interface CaptureBarProps {
  /**
   * Controls before the paperclip, hidden while recording — a switch that makes what is sent a
   * question, a picker for who it goes to. The bar draws them as given.
   */
  children?: JSX.Element;
  /**
   * What the bar takes. Default all of them. Leave out `text` and the field becomes a line saying what
   * the button does; leave out `voice` and `video` and there is no button until something is typed;
   * leave out `photo` and `file` and there is no paperclip.
   */
  kinds?: CaptureBarKind[];
  /** The field's placeholder. Default "Write, or hold to speak". */
  placeholder?: string;
  /** What the bar is, for somebody who cannot see it. Default "Write or record". */
  label?: string;

  /** Whether a recording is running — the recorder's, not the bar's. The bar draws it and its controls. */
  recording?: boolean;
  /** Whether the running recording is hands-free. The bar also knows from its own gesture; either is enough. */
  locked?: boolean;
  /** How long the running recording has been going, in milliseconds. */
  elapsedMs?: number;
  /** The recent levels, 0–1, oldest first, for the wave. */
  levels?: number[];
  /** The longest a recording may be. The bar counts down to it and says send when it is reached. */
  maxMs?: number;
  /** The length of a moment: a ring around the button sweeps once per moment while recording. */
  momentMs?: number;
  /** A sentence above the bar — why recording could not start, what was kept. */
  notice?: string;
  /** Lift the bar with the on-screen keyboard, for a bar fixed to the bottom. Default true. */
  followKeyboard?: boolean;
  /** How long a press must last to start recording. Default 260 ms. */
  holdMs?: number;
  disabled?: boolean;

  /** Words were sent. The field empties itself. */
  onWords?: (words: CaptureBarWords) => void;
  /** A hold began, or the button was pressed from the keyboard: start recording. */
  onVoiceStart?: () => void;
  /** The thumb flicked up, or the keyboard started it: the recording is hands-free. */
  onVoiceLock?: () => void;
  /** Let go, the arrow pressed, or the length reached: send the recording. */
  onVoiceSend?: () => void;
  /** Slid left and let go, or Cancel pressed: keep nothing. */
  onVoiceCancel?: () => void;
  /** Files were chosen — filmed from the button's tap, or brought in by the paperclip. */
  onFiles?: (files: CaptureBarFiles) => void;

  class?: string;
  styles?: Record<string, string | number>;
}
