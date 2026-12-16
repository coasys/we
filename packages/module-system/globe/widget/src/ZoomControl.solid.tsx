/**
 * Zoom buttons over a globe, for `controls: { zoom: true }`. One control for both engines, drawn in the
 * theme's roles rather than either engine's own look, so a globe reads the same whichever draws it and
 * a space's theme reaches the buttons as it reaches the rest of the page.
 */
import type { JSX } from 'solid-js';

const button: JSX.CSSProperties = {
  display: 'grid',
  'place-items': 'center',
  width: '32px',
  height: '32px',
  padding: '0',
  border: 'none',
  background: 'var(--we-role-control-surface, var(--we-role-surface))',
  color: 'var(--we-role-text)',
  font: 'inherit',
  'font-size': '20px',
  'font-weight': '600',
  'line-height': '1',
  cursor: 'pointer',
};

export function ZoomControl(props: { zoomIn: () => void; zoomOut: () => void }) {
  return (
    <div
      style={{
        position: 'absolute',
        top: '12px',
        right: '12px',
        'z-index': '2',
        display: 'flex',
        'flex-direction': 'column',
        gap: '1px',
        overflow: 'hidden',
        'border-radius': 'var(--we-radius-300, 6px)',
        background: 'var(--we-role-border)',
        border: '1px solid var(--we-role-border)',
        'box-shadow': '0 1px 3px var(--we-role-shadow-color, transparent)',
      }}
    >
      <button type="button" style={button} aria-label="Zoom in" onClick={() => props.zoomIn()}>
        +
      </button>
      <button type="button" style={button} aria-label="Zoom out" onClick={() => props.zoomOut()}>
        −
      </button>
    </div>
  );
}
