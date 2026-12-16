import { render } from 'solid-js/web';

import { EditingBar } from './components/EditingBar';
import { EditorOverlay } from './components/EditorOverlay';
import { type EditorHost, EditorHostProvider } from './host';
import { EditorSurfaceProvider, type SurfacePositioning } from './surface';

export interface MountOptions {
  /** Ports the editor reaches its application through. */
  host: EditorHost;
  /**
   * Render the overlay that draws selection and resize handles over the live template.
   *
   * Off by default because it draws *over* the template — an application that mounts the editor
   * beside its content rather than on top of it wants only the editing bar. It is not off for
   * geometry reasons: the overlay normalises against its own root and is container-relative already.
   */
  overlay?: boolean;
  /**
   * Render the editing bar — undo/redo, mode, share, and the way out of a session. Default true.
   *
   * Named for what it is since the pickers left it: choosing a template or theme is the host's
   * business now, and an embedding application supplies its own way of asking that question.
   */
  editingBar?: boolean;
  /**
   * Render the editor's panels.
   *
   * Nothing here does any more, and the option is kept as a no-op rather than removed so an embedding
   * host that passes it keeps working. WE's own shell mounts each panel as a *dock* — placed, sized
   * and moved by the shell exactly as a module's panel is — so the editor has no panel container of
   * its own left to render. An application embedding this and wanting the panels mounts them itself.
   *
   * @deprecated The panels are the host's to place. See `registries/editorDocks.ts` in `@we/app-shell`.
   */
  panels?: boolean;
  /**
   * Whether the mount function makes the element a positioned ancestor, which is what keeps the
   * overlay inside it. Defaults to `container`: an element with no position of its own is given
   * `position: relative`. Pass `viewport` to leave the element as it is.
   *
   * The editing bar is pinned to the top right of the window either way.
   */
  positioning?: SurfacePositioning;
}

/**
 * Mount WE's editing surface into a DOM element.
 *
 * A **mount function rather than a component** on purpose. Solid renders into any DOM node, so a
 * React, Vue or Svelte application integrates by handing over an element — it never imports Solid,
 * never configures a JSX pragma, and never has two reactive runtimes in one bundle. Internally this
 * stays Solid; externally it is a function and a DOM node. The same trick that makes the Lit
 * primitives framework-neutral at the boundary.
 *
 * ```ts
 * const dispose = mountTemplateEditor(document.getElementById('editor')!, { host: myPorts });
 * // …later
 * dispose();
 * ```
 *
 * The returned function unmounts and releases every reactive subscription the surface created.
 *
 * **Geometry.** The editing bar is pinned to the top right of the window, wherever the editor is
 * mounted. A host moves it with `--we-chrome-top`, `--we-chrome-right` and `--we-chrome-rail-width`.
 *
 * The overlay fills the mounted element and normalises every rect against its own root
 * (`toRelative`), so it works wherever it is mounted. It is off by default only because it draws
 * *over* the rendered template — an application that mounts the editor beside its content rather
 * than on top of it does not want it. Pass `overlay: true` when the editor is over the template.
 */
export function mountTemplateEditor(element: HTMLElement, options: MountOptions): () => void {
  const { host, overlay = false, editingBar = true, positioning = 'container' } = options;

  // The overlay is `position: absolute`, so it needs a positioned ancestor, and the element handed to
  // us is the one the caller means. Setting it here rather than documenting it removes the most likely
  // way to mis-integrate: an overlay that fills the window because a `position` was missed.
  if (positioning === 'container' && getComputedStyle(element).position === 'static') {
    element.style.position = 'relative';
  }

  return render(
    () => (
      <EditorHostProvider value={host}>
        <EditorSurfaceProvider value={{ positioning }}>
          {overlay ? <EditorOverlay /> : null}
          {editingBar ? <EditingBar /> : null}
        </EditorSurfaceProvider>
      </EditorHostProvider>
    ),
    element,
  );
}
