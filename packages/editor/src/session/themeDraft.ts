/**
 * The theme being edited: the draft, the role the panel was sent to, and how its edits join the
 * session's history.
 *
 * The draft is the session's, and the host wears it while it is edited (`ThemeLibraryPort.preview`)
 * — every write here is handed to the host in the same step, so what is worn never trails what is
 * edited. What only the host can answer, how a theme is drawn, it is asked for: the settings a theme
 * leaves unset are read from how it looks when the editor opens on it, and again when its base preset
 * changes.
 *
 * History is coalesced in the producer. A run of edits between two saves — a slider dragged, a name
 * typed — is one undo step: the draft as it stood before the first edit is captured, and the entry is
 * made when the draft is saved, which the panel does after the edits settle.
 */
import type { ReactivityPort } from '@we/reactivity';
import { parseOverrides, THEME_SCHEMA_VERSION, type ThemeOverrides } from '@we/schema-shared';

import type { EditorEditingTheme, EditorTheme, ThemeLibraryPort } from '../hostTypes';

/** How the draft's history reaches the session's one stack. */
export interface ThemeHistorySink {
  /** A step to undo back to: the draft before a run of edits that has now been saved. */
  entry: (snapshot: EditorEditingTheme) => void;
  /** The theme's steps are over: a new draft was opened, or the session ended. */
  clear: () => void;
}

export function createThemeDraft(
  reactivity: Pick<ReactivityPort, 'signal' | 'untrack'>,
  themes: ThemeLibraryPort,
  history: ThemeHistorySink,
) {
  const { signal, untrack } = reactivity;
  const [editingTheme, setEditingTheme] = signal<EditorEditingTheme | null>(null);
  /** Every write of the draft, so the host wears it from the same step. */
  const setDraft = (next: EditorEditingTheme | null) => {
    setEditingTheme(next);
    if (next) themes.preview(next);
  };

  /*
    A fresh box per request, so the same role set twice still notifies — see `focusedRole` in the
    session. The port does not promise that an equal write wakes anything.
  */
  const [focusRequest, setFocusRequest] = signal({ role: '' });

  let pendingSnapshot: EditorEditingTheme | null = null;
  let applyingHistory = false;

  function captureSnapshot() {
    if (applyingHistory || pendingSnapshot !== null) return;
    const current = untrack(editingTheme);
    if (!current) return;
    pendingSnapshot = { ...current };
  }

  function commitSnapshot() {
    if (applyingHistory || !pendingSnapshot) return;
    const snapshot = pendingSnapshot;
    pendingSnapshot = null;
    history.entry(snapshot);
  }

  function clearHistory() {
    pendingSnapshot = null;
    history.clear();
  }

  function startEditing(themeId?: string) {
    const base = themeId ? untrack(themes.allThemes).find((t) => t.id === themeId) : untrack(themes.currentTheme);
    if (!base) return;
    clearHistory();
    setDraft({ ...themes.opened(base), isDirty: false });
  }

  function changeBasePreset(preset: string | undefined) {
    const current = untrack(editingTheme);
    if (!current) return;
    captureSnapshot();
    setDraft({ ...themes.rebased(current, preset), isDirty: true });
  }

  function updateEditingOverrides(patch: Partial<ThemeOverrides>) {
    captureSnapshot();
    const prev = untrack(editingTheme);
    if (!prev) return;
    const existing: ThemeOverrides = parseOverrides(prev.overrides);
    // Stamped on write, not on read: `parseOverrides` migrates a theme in memory and leaves what
    // is stored alone, so an installed theme nobody edits is never rewritten under them. The
    // moment an author does change something, what they save is current.
    const merged = { ...existing, ...patch, schemaVersion: THEME_SCHEMA_VERSION };
    setDraft({ ...prev, overrides: JSON.stringify(merged), isDirty: true });
  }

  function updateEditingCss(css: string) {
    captureSnapshot();
    const prev = untrack(editingTheme);
    if (prev) setDraft({ ...prev, css, isDirty: true });
  }

  function updateEditingMeta(fields: { name?: string; icon?: string }) {
    captureSnapshot();
    const prev = untrack(editingTheme);
    if (prev) setDraft({ ...prev, ...fields, isDirty: true });
  }

  async function saveEditingTheme(): Promise<EditorTheme | null> {
    commitSnapshot();
    const editing = untrack(editingTheme);
    if (!editing) return null;
    const saved = await themes.save(editing);
    if (!saved) return null;
    const still = untrack(editingTheme);
    if (saved.id !== editing.id) {
      // Kept as a new theme — one with no record of its own, or a built-in — which is what is edited
      // now, and then what is on screen: in that order, since another theme put on screen while the
      // draft is still the old one's ends the session.
      setDraft({ ...saved, isDirty: false });
      themes.setCurrentTheme(saved.id);
    } else if (still) {
      // What was typed while the save was in flight stays in the draft.
      setDraft({ ...still, isDirty: false });
    }
    return saved;
  }

  /** Put a step of the history back: the draft as it was, saved. */
  async function applySnapshot(snapshot: EditorEditingTheme): Promise<void> {
    pendingSnapshot = null;
    applyingHistory = true;
    setDraft(snapshot);
    await saveEditingTheme();
    applyingHistory = false;
  }

  function cancelEditing() {
    clearHistory();
    // The host puts back what was worn before, with the draft's last state as the saved one's until
    // its save lands.
    themes.preview(null);
    setEditingTheme(null);
  }

  return {
    editingTheme,
    startEditing,
    changeBasePreset,
    updateEditingOverrides: (patch: Record<string, unknown>) => updateEditingOverrides(patch),
    updateEditingCss,
    updateEditingMeta,
    saveEditingTheme,
    cancelEditing,
    applySnapshot,
    focusedRole: () => focusRequest().role,
    focusRole: (role: string) => setFocusRequest({ role }),
  };
}
