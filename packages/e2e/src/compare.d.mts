export const PIXEL_THRESHOLD: number;
export const CHANGED_A_LOT: number;
export const HEIGHT_DELTA: number;

export function comparePixels(
  actual: Buffer,
  baseline: Buffer,
  options?: { threshold?: number },
): { diffPixels: number; ratio: number; sameSize: boolean; diff: Buffer | null };

export function diffText(baseline: string, actual: string, options?: { context?: number }): string[];

export type ShotStatus = 'same' | 'changed' | 'changed a lot' | 'new' | 'missing';

export interface Judgement {
  status: ShotStatus;
  diffPixels: number | null;
  ratio: number | null;
  heightDelta: number | null;
  ariaChanged: boolean;
  ariaDiff: string[];
  diff: Buffer | null;
}

export function judge(options: {
  shot: { png: Buffer; aria: string } | null;
  baseline: { png: Buffer; aria: string } | null;
  threshold?: number;
  changedALot?: number;
  heightDelta?: number;
}): Judgement;
