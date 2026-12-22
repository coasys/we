import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, onMount, Show, untrack } from 'solid-js';

export type * from './ImageCrop.types';
import { Column } from '../../layout/Column/Column.solid';
import { Row } from '../../layout/Row/Row.solid';
import type { ImageCropProps } from './ImageCrop.types';

// ── constants ─────────────────────────────────────────────────────────────────
const OVERLAY = 'var(--we-role-overlay)';
const BORDER = 'rgba(255,255,255,0.9)';
const GRID = 'rgba(255,255,255,0.3)';

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Minimum zoom so the rotated image fully covers the crop box at centre.
 * Derived from requiring all 4 crop-box corners to lie inside the rotated image.
 */
function minZoomForCoverage(imgW: number, imgH: number, cropW: number, cropH: number, angleRad: number) {
  const cos = Math.abs(Math.cos(angleRad));
  const sin = Math.abs(Math.sin(angleRad));
  return Math.max((cropW * cos + cropH * sin) / imgW, (cropW * sin + cropH * cos) / imgH, 0.01);
}

// ── component ─────────────────────────────────────────────────────────────────
export function ImageCrop(allProps: ImageCropProps) {
  const aspect = () => (allProps.aspect === undefined ? 1 : allProps.aspect);
  const outputType = () => allProps.outputType ?? 'image/jpeg';
  const quality = () => allProps.quality ?? 0.9;
  // Canvas height shrinks for wide aspect ratios so the crop zone stays large
  // enough to interact with. Portrait/square images cap at 340px.
  const canvasHeight = createMemo(() => Math.max(120, Math.min(340, Math.round(680 / Math.max(aspect(), 0.25)))));

  let canvas!: HTMLCanvasElement;
  let container!: HTMLDivElement;
  const dpr = window.devicePixelRatio || 1;

  const img = new Image();

  // ── reactive state ──────────────────────────────────────────────────────────
  const [imgLoaded, setImgLoaded] = createSignal(false);
  const [canvasW, setCanvasW] = createSignal(0);
  const [zoom, setZoom] = createSignal(1);
  const [panX, setPanX] = createSignal(0);
  const [panY, setPanY] = createSignal(0);
  // Rotation stored as degrees to avoid float drift on the slider
  const [fineRotDeg, setFineRotDeg] = createSignal(0); // slider: −45…+45
  const [snapRotDeg, setSnapRotDeg] = createSignal(0); // 90° increments: 0|90|180|270
  const [flipH, setFlipH] = createSignal(false);
  const [flipV, setFlipV] = createSignal(false);
  // The zoom that just covers the frame, which the zoom slider counts from (100%).
  const [baseZoom, setBaseZoom] = createSignal(1);
  const wide = () => aspect() > 1.5;
  const previews = () => allProps.previews ?? [];
  const previewCanvases: HTMLCanvasElement[] = [];
  /** The frame's corner radius in canvas px. */
  const frameR = () => Math.min(cropSize().w, cropSize().h) * (allProps.frameRadius ?? 0.04);

  const totalAngleRad = createMemo(() => ((fineRotDeg() + snapRotDeg()) * Math.PI) / 180);

  // ── crop box geometry ───────────────────────────────────────────────────────
  const cropSize = createMemo(() => {
    const W = canvasW();
    const H = canvasHeight();
    const ratio = aspect();
    if (ratio === 0) return { w: W * 0.8, h: H * 0.8 };
    const maxW = W * 0.85;
    const maxH = H * 0.85;
    return maxW / maxH > ratio ? { w: maxH * ratio, h: maxH } : { w: maxW, h: maxW / ratio };
  });
  const cropLeft = createMemo(() => (canvasW() - cropSize().w) / 2);
  const cropTop = createMemo(() => (canvasHeight() - cropSize().h) / 2);

  // Re-fit the image whenever the canvas is first measured or the image first loads,
  // whichever happens last. untrack prevents rotation-signal changes from re-triggering.
  createEffect(() => {
    if (imgLoaded() && canvasW() > 0) {
      untrack(() => resetToFit());
    }
  });

  // ── transform helpers ───────────────────────────────────────────────────────
  function getMinZoom() {
    return minZoomForCoverage(img.naturalWidth, img.naturalHeight, cropSize().w, cropSize().h, totalAngleRad());
  }

  /**
   * Exact pan clamp in the image's local coordinate frame.
   * Transforms pan into image-local axes, clamps so every crop-box corner
   * stays inside the image, then rotates back to world space.
   * Works correctly at any rotation angle — no AABB over-permissiveness.
   */
  function clampPan(px: number, py: number, z: number): [number, number] {
    const angle = totalAngleRad();
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { w: cw, h: ch } = cropSize();
    const sx = flipH() ? -1 : 1;
    const sy = flipV() ? -1 : 1;

    // Coverage constraint involves sx*px and sy*py (flip-adjusted pan).
    // When a flip is active the draw transform is translate→scale(flip)→rotate,
    // so the effective local-frame pan is (sx*px, sy*py) not (px, py).
    const epx = sx * px;
    const epy = sy * py;

    // Transform effective pan to image-local frame
    const localX = epx * cos + epy * sin;
    const localY = -epx * sin + epy * cos;

    // Max reach of any crop-box corner along each local axis
    const extX = (cw / 2) * Math.abs(cos) + (ch / 2) * Math.abs(sin);
    const extY = (cw / 2) * Math.abs(sin) + (ch / 2) * Math.abs(cos);

    // How far the image centre can drift before a corner goes uncovered
    const limitX = Math.max(0, (img.naturalWidth * z) / 2 - extX);
    const limitY = Math.max(0, (img.naturalHeight * z) / 2 - extY);

    const clX = clamp(localX, -limitX, limitX);
    const clY = clamp(localY, -limitY, limitY);

    // Rotate clamped effective pan back to effective-pan space, then undo flip
    const clepx = clX * cos - clY * sin;
    const clepy = clX * sin + clY * cos;
    return [sx * clepx, sy * clepy];
  }

  function applyZoom(newZ: number) {
    const oldZ = zoom();
    const z = Math.max(newZ, getMinZoom());
    // Scale pan proportionally so the image point under the crop center stays fixed.
    const ratio = z / oldZ;
    const [cx, cy] = clampPan(panX() * ratio, panY() * ratio, z);
    setZoom(z);
    setPanX(cx);
    setPanY(cy);
  }

  function resetToFit() {
    const minZ = getMinZoom();
    const fit = Math.max(cropSize().w / img.naturalWidth, cropSize().h / img.naturalHeight, minZ);
    setBaseZoom(fit);
    setZoom(fit);
    setPanX(0);
    setPanY(0);
  }

  // ── draw ────────────────────────────────────────────────────────────────────
  createEffect(() => {
    if (!imgLoaded() || !canvasW()) return;

    const W = canvasW();
    const H = canvasHeight();
    const z = zoom();
    const px = panX();
    const py = panY();
    const angle = totalAngleRad();
    const { w: cw, h: ch } = cropSize();
    const cl = cropLeft();
    const ct = cropTop();

    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(dpr, dpr);

    // Image
    ctx.save();
    ctx.translate(W / 2 + px, H / 2 + py);
    ctx.scale(flipH() ? -1 : 1, flipV() ? -1 : 1);
    ctx.rotate(angle);
    ctx.drawImage(
      img,
      (-img.naturalWidth * z) / 2,
      (-img.naturalHeight * z) / 2,
      img.naturalWidth * z,
      img.naturalHeight * z,
    );
    ctx.restore();

    // The previews: the framed part of the picture, before anything is drawn over it.
    previews().forEach((p, i) => {
      const pc = previewCanvases[i];
      const pctx = pc?.getContext('2d');
      if (!pctx) return;
      pctx.clearRect(0, 0, pc.width, pc.height);
      pctx.drawImage(canvas, cl * dpr, ct * dpr, cw * dpr, ch * dpr, 0, 0, pc.width, pc.height);
    });

    // Dim everything outside the frame, which is the shape the picture will be drawn in.
    const r = frameR();
    ctx.fillStyle = OVERLAY;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.roundRect(cl, ct, cw, ch, r);
    ctx.fill('evenodd');

    // Thirds, inside the frame.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cl, ct, cw, ch, r);
    ctx.clip();
    ctx.strokeStyle = GRID;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let i = 1; i < 3; i++) {
      ctx.moveTo(cl + (cw / 3) * i, ct);
      ctx.lineTo(cl + (cw / 3) * i, ct + ch);
      ctx.moveTo(cl, ct + (ch / 3) * i);
      ctx.lineTo(cl + cw, ct + (ch / 3) * i);
    }
    ctx.stroke();
    ctx.restore();

    // The frame's edge.
    ctx.strokeStyle = BORDER;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cl, ct, cw, ch, r);
    ctx.stroke();

    ctx.restore(); // DPR scale
  });

  // ── pointer pan ─────────────────────────────────────────────────────────────
  let drag: { x: number; y: number; px: number; py: number } | null = null;

  function onPointerDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, px: panX(), py: panY() };
  }
  function onPointerMove(e: PointerEvent) {
    if (!drag) return;
    const [cx, cy] = clampPan(drag.px + e.clientX - drag.x, drag.py + e.clientY - drag.y, zoom());
    setPanX(cx);
    setPanY(cy);
  }
  function onPointerUp() {
    drag = null;
  }

  // ── wheel zoom ───────────────────────────────────────────────────────────────
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    applyZoom(zoom() * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
  }

  // ── pinch zoom ───────────────────────────────────────────────────────────────
  const ptrs = new Map<number, PointerEvent>();
  let pinchDist = 0;

  function onPinchDown(e: PointerEvent) {
    ptrs.set(e.pointerId, e);
  }
  function onPinchMove(e: PointerEvent) {
    ptrs.set(e.pointerId, e);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinchDist > 0) applyZoom(zoom() * (d / pinchDist));
      pinchDist = d;
    }
  }
  function onPinchUp(e: PointerEvent) {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinchDist = 0;
  }

  // ── rotation ─────────────────────────────────────────────────────────────────
  function onSlider(e: Event) {
    const newDeg = Number((e as CustomEvent).detail);
    const oldAngle = ((fineRotDeg() + snapRotDeg()) * Math.PI) / 180;
    const newAngle = ((newDeg + snapRotDeg()) * Math.PI) / 180;
    const delta = newAngle - oldAngle;

    // Rotate the pan vector by the rotation delta so the image point currently
    // under the crop center stays fixed — i.e. rotation pivots around the crop zone.
    // When one axis is flipped (but not both), the effective rotation direction of
    // the pan correction inverts, hence multiplying sin terms by the flip sign product.
    const cos = Math.cos(delta);
    const sin = Math.sin(delta);
    const fSign = (flipH() ? -1 : 1) * (flipV() ? -1 : 1);
    const rpx = panX() * cos - fSign * panY() * sin;
    const rpy = fSign * panX() * sin + panY() * cos;

    setFineRotDeg(newDeg);
    const minZ = minZoomForCoverage(img.naturalWidth, img.naturalHeight, cropSize().w, cropSize().h, newAngle);
    setZoom((z) => Math.max(z, minZ));
    const [cx, cy] = clampPan(rpx, rpy, zoom());
    setPanX(cx);
    setPanY(cy);
  }

  function toggleFlipH() {
    setFlipH((v) => !v);
    const [cx, cy] = clampPan(panX(), panY(), zoom());
    setPanX(cx);
    setPanY(cy);
  }
  function toggleFlipV() {
    setFlipV((v) => !v);
    const [cx, cy] = clampPan(panX(), panY(), zoom());
    setPanX(cx);
    setPanY(cy);
  }

  function snapRotateLeft() {
    setSnapRotDeg((s) => (s - 90 + 360) % 360);
    setFineRotDeg(0);
    resetToFit();
  }

  /** Back to the picture as it came: no turn, flip or straightening, and fitted to the frame. */
  function resetAll() {
    setSnapRotDeg(0);
    setFineRotDeg(0);
    setFlipH(false);
    setFlipV(false);
    resetToFit();
  }

  function snapRotateRight() {
    setSnapRotDeg((s) => (s + 90) % 360);
    setFineRotDeg(0);
    resetToFit();
  }

  // ── export ────────────────────────────────────────────────────────────────────
  function getCroppedFile(): Promise<File> {
    const W = canvasW();
    const H = canvasHeight();
    const z = zoom();
    const px = panX();
    const py = panY();
    const angle = totalAngleRad();
    const { w: cw, h: ch } = cropSize();
    const cl = cropLeft();
    const ct = cropTop();

    // Offscreen canvas: big enough for any rotation, drawn at natural (1×) scale
    const offW = img.naturalWidth + img.naturalHeight;
    const offH = offW;
    const off = document.createElement('canvas');
    off.width = offW;
    off.height = offH;
    const octx = off.getContext('2d')!;
    octx.translate(offW / 2, offH / 2);
    octx.scale(flipH() ? -1 : 1, flipV() ? -1 : 1);
    octx.rotate(angle);
    octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2, img.naturalWidth, img.naturalHeight);

    // Map crop box (canvas coords) → offscreen coords.
    // offX = (canvasX − imageCanvasCentre) / zoom + offW/2
    const srcX = (cl - (W / 2 + px)) / z + offW / 2;
    const srcY = (ct - (H / 2 + py)) / z + offH / 2;
    const srcW = cw / z;
    const srcH = ch / z;

    let outW = srcW;
    let outH = srcH;
    if (allProps.maxSize && Math.max(outW, outH) > allProps.maxSize) {
      const s = allProps.maxSize / Math.max(outW, outH);
      outW *= s;
      outH *= s;
    }
    outW = Math.round(outW);
    outH = Math.round(outH);

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    out.getContext('2d')!.drawImage(off, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

    const type = outputType();
    const q = quality();
    const rawName = allProps.fileName ?? 'image';
    const ext = type.split('/')[1] ?? 'jpg';
    const baseName = rawName.replace(/\.[^.]+$/, '');

    return new Promise<File>((resolve, reject) => {
      out.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Canvas toBlob returned null'));
            return;
          }
          resolve(new File([blob], `${baseName}.${ext}`, { type }));
        },
        type,
        q,
      );
    });
  }

  // ── mount ─────────────────────────────────────────────────────────────────────
  onMount(() => {
    // Use ResizeObserver so we get the correct CSS width even when mounting inside
    // a modal whose layout isn't complete at the first paint.
    const ro = new ResizeObserver(([entry]) => {
      setCanvasW(entry.contentRect.width);
    });
    ro.observe(container);
    onCleanup(() => ro.disconnect());

    canvas.addEventListener('wheel', onWheel, { passive: false });
    onCleanup(() => canvas.removeEventListener('wheel', onWheel));

    img.onload = () => {
      setImgLoaded(true);
      allProps.onReady?.({ getCroppedFile });
    };
    /*
      A picture that will not decode still has to hand back the handle.

      `onReady` is how the consumer gets `getCroppedFile`, and it was only called from `onload` — so
      a file the browser refuses (a truncated upload, a `.heic` on a browser that cannot read one, a
      revoked object URL) left the crop dialog on screen with a Save button wired to a function
      nobody had been given. Nothing said why, and nothing ever would.

      The handle goes over anyway. `getCroppedFile` has an unloaded image to work from and answers
      accordingly; what matters is that the consumer is in a position to find out, rather than
      holding a dialog that cannot be completed or explained.
    */
    img.onerror = () => {
      console.error('ImageCrop: could not load the image', allProps.src);
      allProps.onReady?.({ getCroppedFile });
    };
    img.src = allProps.src;
  });

  // ── render ────────────────────────────────────────────────────────────────────
  const zoomPercent = () => Math.round((zoom() / baseZoom()) * 100);
  const degrees = () => {
    const d = fineRotDeg();
    return d > 0 ? `+${d}°` : d < 0 ? `−${Math.abs(d)}°` : '0°';
  };

  /** A row of the controls: its name, then what it holds. */
  const control = (label: string, body: JSX.Element) => (
    <Row width="100%" ay="center" gap="300">
      <we-text fontSize="100" color="text-muted" width="5rem" flexShrink="0">
        {label}
      </we-text>
      {body}
    </Row>
  );

  /** Two small buttons drawn as one group. */
  const group = (buttons: { label: string; icon: string; onClick: () => void }[]) => (
    <Row gap="0" border="1px solid border" r="control" overflow="hidden" flexShrink="0">
      <For each={buttons}>
        {(b) => (
          <we-tooltip content={b.label}>
            <we-button size="sm" square variant="ghost" r="0" label={b.label} onClick={b.onClick}>
              <we-icon name={b.icon} />
            </we-button>
          </we-tooltip>
        )}
      </For>
    </Row>
  );

  const stage = (
    <Column
      // Measured for the canvas's width: the stage, not the step, since previews may sit beside it.
      ref={(el) => {
        container = el;
      }}
      position="relative"
      flex="1"
      minWidth="0"
      width="100%"
    >
      <canvas
        ref={(el) => {
          canvas = el;
        }}
        width={canvasW() * dpr}
        height={canvasHeight() * dpr}
        style={{
          display: 'block',
          width: '100%',
          height: `${canvasHeight()}px`,
          cursor: 'grab',
          'touch-action': 'none',
          'border-radius': 'var(--we-radius-400)',
          background: 'var(--we-role-surface-sunken)',
        }}
        onPointerDown={(e) => {
          onPointerDown(e);
          onPinchDown(e);
        }}
        onPointerMove={(e) => {
          onPointerMove(e);
          onPinchMove(e);
        }}
        onPointerUp={(e) => {
          onPointerUp();
          onPinchUp(e);
        }}
        onPointerLeave={(e) => {
          onPointerUp();
          onPinchUp(e);
        }}
      />
      {/* What the frame does, on the picture, where the hands are. */}
      <we-text
        position="absolute"
        bottom="200"
        left="50%"
        transform="translateX(-50%)"
        px="200"
        py="050"
        r="pill"
        bg="overlay"
        color="on-inverse"
        fontSize="100"
        whiteSpace="nowrap"
        pointerEvents="none"
      >
        Drag to move · scroll or pinch to zoom
      </we-text>
    </Column>
  );

  const previewList = (
    <Show when={previews().length}>
      <Column gap="300" flexShrink="0" ax="start">
        <we-text variant="overline" color="text-faint">
          Preview
        </we-text>
        <For each={previews()}>
          {(p, i) => (
            <Row gap="200" ay="center">
              <canvas
                ref={(el) => {
                  previewCanvases[i()] = el;
                }}
                width={p.width * dpr}
                height={p.height * dpr}
                style={{
                  width: `${p.width}px`,
                  height: `${p.height}px`,
                  'border-radius': `${Math.min(p.width, p.height) * (p.radius ?? allProps.frameRadius ?? 0.04)}px`,
                  background: 'var(--we-role-surface-sunken)',
                  'flex-shrink': '0',
                }}
              />
              <Show when={p.label}>
                <we-text fontSize="100" color="text-muted">
                  {p.label}
                </we-text>
              </Show>
            </Row>
          )}
        </For>
      </Column>
    </Show>
  );

  return (
    <Column gap="400" width="100%">
      <Show
        when={wide()}
        fallback={
          <Row width="100%" gap="400" ay="start">
            {stage}
            {previewList}
          </Row>
        }
      >
        {stage}
        {previewList}
      </Show>

      <Column width="100%" gap="200">
        {control(
          'Zoom',
          <Row flex="1" ay="center" gap="200">
            <we-icon name="minus" size="xs" color="text-faint" />
            <we-slider
              flex="1"
              min={100}
              max={400}
              step={1}
              value={zoomPercent()}
              label="Zoom"
              on:input={(e: Event) => applyZoom((baseZoom() * Number((e as CustomEvent).detail)) / 100)}
            />
            <we-icon name="plus" size="xs" color="text-faint" />
            <we-text fontSize="100" color="text-muted" width="3rem" textAlign="end">
              {zoomPercent()}%
            </we-text>
          </Row>,
        )}
        {control(
          'Straighten',
          <Row flex="1" ay="center" gap="200">
            <we-slider
              flex="1"
              min={-45}
              max={45}
              step={0.5}
              value={fineRotDeg()}
              label="Straighten"
              on:input={onSlider}
            />
            <we-text fontSize="100" color="text-muted" width="3rem" textAlign="end">
              {degrees()}
            </we-text>
          </Row>,
        )}
        {control(
          'Turn',
          <Row flex="1" ay="center" gap="200">
            {group([
              { label: 'Turn left', icon: 'arrow-counter-clockwise', onClick: snapRotateLeft },
              { label: 'Turn right', icon: 'arrow-clockwise', onClick: snapRotateRight },
            ])}
            {group([
              { label: 'Flip horizontally', icon: 'flip-horizontal', onClick: toggleFlipH },
              { label: 'Flip vertically', icon: 'flip-vertical', onClick: toggleFlipV },
            ])}
            <Row flex="1" />
            <we-button size="sm" variant="outline" onClick={resetAll}>
              Reset
            </we-button>
          </Row>,
        )}
      </Column>
    </Column>
  );
}
