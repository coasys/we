import { createContext, useContext } from 'solid-js';

/**
 * How the editor treats the element it is mounted into.
 *
 * - `container` — `mountTemplateEditor` makes the element a positioned ancestor when it is not one
 *   already, so the overlay fills that element.
 * - `viewport` — the element is left as it is. Also what a surface rendered without
 *   `mountTemplateEditor` reads, as in WE's shell.
 *
 * Nothing in this package reads it to place itself: the editing bar is pinned to the window either
 * way, and the host places the panels.
 */
export type SurfacePositioning = 'viewport' | 'container';

export interface EditorSurface {
  positioning: SurfacePositioning;
}

const SurfaceContext = createContext<EditorSurface>({ positioning: 'viewport' });

export const EditorSurfaceProvider = SurfaceContext.Provider;

export function useEditorSurface(): EditorSurface {
  return useContext(SurfaceContext);
}
