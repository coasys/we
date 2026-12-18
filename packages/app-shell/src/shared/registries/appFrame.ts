/**
 * The bands the app's own chrome holds, as the app template declares them — see `AppFrame`.
 *
 * A signal, so everything sized against the chrome follows when the app template changes: the shell's
 * geometry (its `viewport` reads this), the content viewport's offsets, and the CSS variables that
 * chrome outside the shell's arithmetic reads (`--we-sidebar-width`, `--we-chrome-rail-width`).
 */
import { type AppFrame, DEFAULT_APP_FRAME } from '@shared/kernels/dockLayout';
import type { ReactivityPort } from '@we/reactivity';
import type { PanelFrame, TemplateMeta } from '@we/schema-shared';

type Edges = Partial<Record<'left' | 'right' | 'top' | 'bottom', PanelFrame>>;

export type AppFrameState = ReturnType<typeof createAppFrame>;

/** One app's frame. The app keeps one (`frameworks/solid/stores/hostState.ts`). */
export function createAppFrame({ signal, untrack }: Pick<ReactivityPort, 'signal' | 'untrack'>) {
  const [frame, setFrame] = signal<AppFrame>(DEFAULT_APP_FRAME);

  /**
   * Take a frame from an app template's `meta.frame`. A declared frame names every band it holds; a
   * band it leaves out is empty. An app template that declares none keeps the built-in furniture.
   *
   * `narrow` is whether the window is below the `sm` breakpoint (`layoutStore.narrowWindow`). There an
   * app's `frame.narrow` replaces the frame, because a sidebar a phone has no width for becomes a bar
   * across the top and the content has to clear that instead. An app that declares no narrow frame has
   * the same frame at every width.
   *
   * `covered` is whether a cover has asked for the *whole* window (`layoutStore.chromeCovered` — a
   * phone's thread, marked `data-we-covers-window="window"`). Then the app holds no bands at all, so
   * the surface the cover stands in reaches every edge and the cover has the window it asked for.
   * Reached only on a narrow window: a `"window"` mark is not a cover on a wider one
   * (`windowCover.ts`), so the bands a wide window keeps are never the mark's to take — and the
   * surface measuring its tier never has it moved from under it.
   */
  function declareAppFrame(
    declared: (Partial<AppFrame> & { narrow?: Partial<AppFrame> }) | undefined,
    narrow = false,
    covered = false,
  ): void {
    const bands = covered ? {} : narrow && declared?.narrow ? declared.narrow : declared;
    const next = bands
      ? { left: bands.left ?? 0, right: bands.right ?? 0, top: bands.top ?? 0, bottom: bands.bottom ?? 0 }
      : DEFAULT_APP_FRAME;
    const now = untrack(frame);
    if (now.left === next.left && now.right === next.right && now.top === next.top && now.bottom === next.bottom)
      return;
    setFrame(next);
  }

  const [edgeFrames, setEdgeFrames] = signal<Edges>({});

  /** Take the edges' default frames from an app template's `meta.edges`. */
  function declareAppEdges(declared: TemplateMeta['edges']): void {
    const next: Edges = {};
    for (const [edge, setting] of Object.entries(declared ?? {}))
      if (setting?.frame) next[edge as keyof typeof next] = setting.frame;
    const now = untrack(edgeFrames);
    const same = Object.keys({ ...now, ...next }).every(
      (edge) => now[edge as keyof typeof now] === next[edge as keyof typeof next],
    );
    if (!same) setEdgeFrames(next);
  }

  return {
    /** The frame now in force. */
    appFrame: frame,
    declareAppFrame,
    /** How a panel pushing the content aside at each edge is framed by default, as the app declares it. */
    appEdgeFrames: edgeFrames,
    declareAppEdges,
  };
}
