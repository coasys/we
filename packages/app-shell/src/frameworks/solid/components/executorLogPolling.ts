/** A mounted log panel polls only in a visible window; never overlap slow reads. */
export function pollExecutorLog(
  refresh: () => void | Promise<void>,
  visibility: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>,
) {
  let disposed = false;
  let busy = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = async () => {
    if (disposed || busy || visibility.visibilityState !== 'visible') return;
    busy = true;
    try {
      await refresh();
    } catch {
      // The runtime call runner owns the visible error. A failed poll must not kill future polls.
    } finally {
      busy = false;
    }
  };
  const changed = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    if (!disposed && visibility.visibilityState === 'visible') {
      void tick();
      timer = setInterval(() => void tick(), 2000);
    }
  };
  visibility.addEventListener('visibilitychange', changed);
  changed();
  return () => {
    disposed = true;
    if (timer !== undefined) clearInterval(timer);
    visibility.removeEventListener('visibilitychange', changed);
  };
}

/** Filter complete records, retaining continuation lines belonging to a selected record. */
export function filterExecutorLog(text: string, search: string, level: string): string {
  const needle = search.toLowerCase();
  return text
    .split(/\n(?=.*\b(?:TRACE|DEBUG|INFO|WARN|ERROR)\b)/)
    .filter(
      (record) =>
        (!needle || record.toLowerCase().includes(needle)) &&
        (!level || new RegExp(`\\b${level}\\b`, 'i').test(record)),
    )
    .join('\n');
}
