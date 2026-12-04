/**
 * The editor's host port, bound to a Solid context so the components reach it with `useEditorHost`.
 *
 * The port's types are in `hostTypes.ts`, which loads nothing of Solid: the editing session
 * (`@we/editor/session`) is written against them and runs on any reactivity. This file is the one
 * place they meet Solid.
 */
import { createContext, useContext } from 'solid-js';

import type { EditorHost } from './hostTypes';

export * from './hostTypes';

const EditorHostContext = createContext<EditorHost>();

export const EditorHostProvider = EditorHostContext.Provider;

export function useEditorHost(): EditorHost {
  const host = useContext(EditorHostContext);
  if (!host) throw new Error('useEditorHost must be used within an EditorHostProvider');
  return host;
}
