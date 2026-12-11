import { describe, expect, it, vi } from 'vitest';

import { runLogFileAction } from './logFileActions.js';

describe('native log file actions', () => {
  it('reports a rejected file action in the native UI and log', async () => {
    const error = new Error('Permission denied');
    const dialog = { showErrorBox: vi.fn() };
    const log = vi.fn();
    await runLogFileAction(
      async () => {
        throw error;
      },
      dialog,
      log,
    );
    expect(log).toHaveBeenCalledWith(error);
    expect(dialog.showErrorBox).toHaveBeenCalledWith('Could not access executor logs', 'Permission denied');
  });

  it('keeps cancellation and successful actions silent', async () => {
    const dialog = { showErrorBox: vi.fn() };
    const log = vi.fn();
    await runLogFileAction(async () => ({ canceled: true }), dialog, log);
    await runLogFileAction(async () => undefined, dialog, log);
    expect(log).not.toHaveBeenCalled();
    expect(dialog.showErrorBox).not.toHaveBeenCalled();
  });
});
