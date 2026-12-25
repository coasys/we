import type { Browser, BrowserContext, Page } from 'playwright-core';

/** Headless Chrome with a fake camera and microphone; `fakeAudio` is a WAV the microphone plays. */
export function launchBrowser(options?: { fakeAudio?: string; headless?: boolean }): Promise<Browser>;

export interface Device {
  name: string;
  context: BrowserContext;
  /** A new tab on this device; its console is kept in `logs` under `<name>/<label>`. */
  tab(label: string): Promise<Page>;
  logs: string[];
  close(): Promise<void>;
}

/** A browser profile signed in as `account` on `executor`. */
export function device(
  browser: Browser,
  executor: { url: string },
  account: { label: string; token: string },
  options?: {
    name?: string;
    viewport?: { width: number; height: number };
    /** `desktop`, `phone` or `wide` (`SIZES`): that window, scale 1, touch and mobile for the phone, reduced motion. Wins over `viewport`. */
    size?: 'desktop' | 'phone' | 'wide';
    /** The time the page's `Date` is fixed at, its timers still running. */
    clock?: Date | string | number;
    /** `false` hands the page no session, as a first start. Default `true`. */
    session?: boolean;
  },
): Promise<Device>;

/** How many of a page's peer connections are not closed. */
export function openConnections(page: Page): Promise<number>;

/** Each shown video's width and the frames it decoded over `ms`. */
export function videoFlow(page: Page, ms?: number): Promise<Array<{ width: number; frames: number }>>;

export interface SentTrack {
  kind: 'audio' | 'video' | null;
  enabled?: boolean;
  live?: boolean;
}

/** Per peer connection: its state and what each sender sends. */
export function sentTracks(page: Page): Promise<Array<{ state: string; senders: SentTrack[] }>>;
