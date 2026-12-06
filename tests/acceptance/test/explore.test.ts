/** `explore` on its way out: what it started stops, whichever part of the stopping fails. */
import { describe, expect, it, vi } from 'vitest';

const stopped = vi.hoisted(() => ({ display: 0 }));

vi.mock('../src/session.ts', () => ({ inSession: async () => true }));
vi.mock('../src/world/checkout.ts', () => ({ resolveCheckout: () => ({}) }));
vi.mock('../src/world/local.ts', () => ({
  LocalWorld: {
    start: async () => ({
      dir: '/nowhere',
      logs: '/nowhere',
      stop: async () => {
        throw new Error('still running after the world stopped');
      },
    }),
  },
}));
vi.mock('../src/drivers/display.ts', () => ({
  Display: { start: async () => ({ name: ':1', stop: async () => void (stopped.display += 1) }) },
}));
// The app does not start, so `explore` goes straight to stopping what it has.
vi.mock('../src/drivers/desktop.ts', () => ({
  DesktopApp: {
    launch: async () => {
      throw new Error('no app');
    },
  },
}));

describe('explore', () => {
  it('stops the display when the world does not stop, and reports the world’s failure', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logged = vi.spyOn(console, 'log').mockImplementation(() => {});
    const exitCode = process.exitCode;
    try {
      await import('../src/explore.ts');
      await vi.waitFor(() => expect(reported).toHaveBeenCalled());
      expect(stopped.display).toBe(1);
      expect(String(reported.mock.calls[0][0])).toContain('still running after the world stopped');
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = exitCode;
      reported.mockRestore();
      logged.mockRestore();
    }
  });
});
