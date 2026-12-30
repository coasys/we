import type { Locator, Page } from 'playwright-core';

export interface SizeSpec {
  width: number;
  height: number;
  isMobile: boolean;
  hasTouch: boolean;
}
export type SizeName = 'desktop' | 'phone' | 'wide';
export const SIZES: Record<SizeName, SizeSpec>;

export function shotName(state: string, size: string): string;
export function shotKey(parts: { group: string; view: string; state: string; size: string }): string;
export function normalizeAria(text: string): string;
export function ariaText(page: Page): Promise<string>;
export function settle(page: Page, options?: { timeout?: number; interval?: number }): Promise<string>;
export function scrollToTop(page: Page): Promise<void>;

export interface ViewShot {
  key: string;
  file: string;
  ariaFile: string;
  aria: string;
  rawAria: string;
  width: number;
  height: number;
  bytes: number;
  retried: boolean;
  fullFile: string | null;
  maskNames: string[];
}
export function viewShot(options: {
  page: Page;
  dir: string;
  group: string;
  view: string;
  state: string;
  size: string;
  masks?: Locator[];
  maskNames?: string[];
  style?: string;
  settleOptions?: { timeout?: number; interval?: number };
}): Promise<ViewShot>;

export function pngSize(buffer: Buffer): { width: number; height: number };
export function directorySize(dir: string, options?: { except?: string[] }): number;

export class Manifest {
  constructor(options: { dir: string; meta?: Record<string, unknown> });
  dir: string;
  meta: Record<string, unknown>;
  entries: Record<string, unknown>[];
  groups: Record<string, { durationMs: number; [key: string]: unknown }>;
  cost: Record<string, unknown>;
  record<T extends Record<string, unknown>>(entry: T): T;
  group(name: string, durationMs: number, extra?: Record<string, unknown>): void;
  toJSON(): Record<string, unknown>;
  write(): string;
}

export interface MemoryReading {
  peakTreeMb: number | null;
  peakHostUsedMb: number | null;
  startHostUsedMb: number | null;
  cgroupPeakMb: number | null;
  samples: number;
}
export function sampleMemory(options?: { pid?: number; intervalMs?: number }): { stop(): MemoryReading };
