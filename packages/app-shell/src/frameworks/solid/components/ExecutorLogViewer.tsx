/** Host-only runtime diagnostics. Mounting the open panel owns its visibility-aware poller. */
import { Column, Row } from '@we/components/solid';
import { createEffect, createMemo, createSignal, For, onCleanup, onMount } from 'solid-js';

import { executorLogHeader, filterExecutorLog, pollExecutorLog } from './executorLogPolling';

const levelColors: Record<string, string> = {
  ERROR: 'var(--we-role-danger-text)',
  WARN: 'var(--we-role-warning-text)',
  INFO: 'var(--we-role-success-text)',
  DEBUG: 'var(--we-role-blue-text)',
  TRACE: 'var(--we-role-purple-text)',
};

function renderRecord(line: string) {
  const match = executorLogHeader.exec(line);
  const [header, prefix, level] = match ?? ['', '', ''];
  const gap = line.slice(header.length).startsWith(' ') ? ' ' : '';
  return (
    <span style={{ display: 'flex', 'flex-wrap': 'wrap', 'white-space': 'pre-wrap', 'min-height': '1lh' }}>
      <span style={{ flex: '0 1 54ch', 'min-width': 0 }}>
        <span style={{ opacity: 0.72 }}>{prefix}</span>
        {level && (
          <span data-level={level} style={{ color: levelColors[level], 'font-weight': 600 }}>
            {level}
          </span>
        )}
        {header.slice(prefix.length + level.length)}
        {gap}
      </span>
      <span
        data-log-message={level}
        style={{
          color: level === 'WARN' || level === 'ERROR' ? levelColors[level] : 'inherit',
          flex: '1 1 30ch',
          'min-width': 0,
        }}
      >
        {line.slice(header.length + gap.length)}
      </span>
    </span>
  );
}

export interface ExecutorLogViewerProps {
  code: string;
  error?: string;
  onActive: (visible: boolean) => void;
  onRefresh: (lines: number) => void | Promise<void>;
}

export default function ExecutorLogViewer(props: ExecutorLogViewerProps) {
  const [lines, setLines] = createSignal(200);
  const [search, setSearch] = createSignal('');
  const [level, setLevel] = createSignal('');
  const [following, setFollowing] = createSignal(true);
  const shown = createMemo(() => filterExecutorLog(props.code, search(), level()));
  let area: (HTMLElement & { updateComplete?: Promise<unknown> }) | undefined;
  const viewport = () => area?.shadowRoot?.querySelector<HTMLElement>("[part='base']");
  onMount(() => {
    onCleanup(
      pollExecutorLog(
        () => props.onRefresh(lines()),
        document,
        (visible) => props.onActive(visible),
      ),
    );
    let alive = true;
    const scrolled = () => setFollowing(Math.abs(viewport()?.scrollTop ?? 0) < 24);
    void Promise.resolve(area?.updateComplete).then(() => {
      if (alive) viewport()?.addEventListener('scroll', scrolled);
    });
    onCleanup(() => {
      alive = false;
      viewport()?.removeEventListener('scroll', scrolled);
    });
  });
  createEffect(() => {
    shown();
    if (following())
      queueMicrotask(() => {
        const scroller = viewport();
        if (scroller && following()) scroller.scrollTop = 0;
      });
  });
  return (
    <Column gap="300" styles={{ width: '100%' }}>
      <Row gap="300" wrap={true} ay="center">
        <we-select
          label="Log lines"
          value={`${lines()}`}
          options={[200, 1000, 2000].map((n) => ({ label: `${n} lines`, value: `${n}` }))}
          on:change={(event: CustomEvent<string>) => {
            setLines(Number(event.detail));
            if (document.visibilityState === 'visible') void props.onRefresh(lines());
          }}
        />
        <we-input
          label="Filter log text"
          placeholder="Filter text"
          value={search()}
          on:input={(event: CustomEvent<string>) => setSearch(event.detail)}
        />
        <we-select
          label="Log level"
          value={level()}
          options={['', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'].map((value) => ({
            label: value || 'All levels',
            value,
          }))}
          on:change={(event: CustomEvent<string>) => setLevel(event.detail)}
        />
        <we-button
          size="sm"
          variant="soft"
          text={following() ? 'Following tail' : 'Follow tail'}
          on:click={() => setFollowing(true)}
        />
      </Row>
      <we-text color="text-muted" variant="footnote">
        {props.error}
      </we-text>
      <we-scroll-area ref={area} pin="end" maxHeight="50dvh" minHeight="10rem" width="100%">
        <pre
          aria-label="Executor log"
          tabindex="0"
          style={{
            margin: 0,
            display: 'grid',
            'grid-template-columns': 'minmax(0, 1fr)',
            'white-space': 'normal',
            'overflow-wrap': 'anywhere',
          }}
        >
          <For each={shown()} fallback="No matching log lines.">
            {(line, index) => (
              <>
                {index() ? '\n' : ''}
                {renderRecord(line)}
              </>
            )}
          </For>
        </pre>
      </we-scroll-area>
    </Column>
  );
}
