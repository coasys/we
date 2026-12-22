/** A mounted log panel polls only in a visible window; never overlap slow reads. */
export function pollExecutorLog(
  refresh: () => void | Promise<void>,
  visibility: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>,
  activity: (visible: boolean) => void = () => {},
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
      // The diagnostic store owns its isolated error. A failed poll must not kill future polls.
    } finally {
      busy = false;
    }
  };
  const changed = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    activity(!disposed && visibility.visibilityState === 'visible');
    if (!disposed && visibility.visibilityState === 'visible') {
      void tick();
      timer = setInterval(() => void tick(), 2000);
    }
  };
  visibility.addEventListener('visibilitychange', changed);
  changed();
  return () => {
    disposed = true;
    activity(false);
    if (timer !== undefined) clearInterval(timer);
    visibility.removeEventListener('visibilitychange', changed);
  };
}

export const executorLogHeader = /^(\[\d{4}-\d{2}-\d{2}T[^\s]+\s+)(TRACE|DEBUG|INFO|WARN|ERROR)\s+[^\]]+\]/;

/** Rust's file format: [UTC LEVEL target] message; continuation text cannot change severity. */
export function filterExecutorLog(text: string, search: string, level: string): string {
  const records: { level: string; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    const header = executorLogHeader.exec(line);
    if (header || !records.length) records.push({ level: header?.[2] ?? '', lines: [line] });
    else records[records.length - 1].lines.push(line);
  }
  const needle = search.toLowerCase();
  return records
    .filter(
      (record) =>
        (!level || record.level === level) && (!needle || record.lines.join('\n').toLowerCase().includes(needle)),
    )
    .map((record) => record.lines.join('\n'))
    .join('\n');
}
