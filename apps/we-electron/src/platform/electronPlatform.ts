import { createDesktopPlatform } from '@we/app-shell/shared';

// Import auto-generated port mapping
import portMap from '../../electron/seed-port-map.json';

/**
 * The registry lives in the main process — it has to, because the data path is
 * needed to spawn the executor before any renderer exists. Everything below is
 * the IPC surface over it; the adapter shape itself is shared with Tauri via
 * createDesktopPlatform.
 */
export const electronPlatform = createDesktopPlatform({
  platform: 'electron',
  portMap,
  // Vite's built-in DEV flag — true in dev server, false in production build.
  isDevelopment: () => import.meta.env.DEV,
  accounts: {
    list: () => window.electron.listAccounts(),
    create: () => window.electron.createAccount(),
    setDisplay: (id, display) => window.electron.setAccountDisplay(id, display),
    select: (id) => window.electron.selectAccount(id),
    remove: (id) => window.electron.removeAccount(id),
    applySelection: () => window.electron.applyAccountSelection(),
  },
  // The executor is a child process here, so restarting it leaves the window in place. Its settings
  // are its own config file, which the settings page writes through `runtime.setConfig`, so the
  // host keeps none.
  executor: {
    restart: () => window.electron.restartExecutor(),
    canManageLogs: () => window.electron.canManageExecutorLogs(),
    openLogFolder: () => window.electron.openExecutorLogFolder(),
    exportLogs: () => window.electron.exportExecutorLogs(),
    chooseFile: (options) => window.electron.chooseFile(options),
    // Present only when the preload has it, so the settings page falls back otherwise.
    ...(window.electron.saveHostingSmtpPassword
      ? { saveHostingSmtpPassword: (password: string) => window.electron.saveHostingSmtpPassword!(password) }
      : {}),
    ...(window.electron.checkFiles ? { checkFiles: (files) => window.electron.checkFiles!(files) } : {}),
    // The tray's "Startup settings…". An older main process has no such ask: nothing to hear.
    onOpenSettings: (listener) => window.electron.executor?.onOpenSettings?.(listener) ?? (() => {}),
  },
  saveFile: (file) => window.electron.saveFile(file),
  /*
    Only reached on a machine whose OS has no picker of its own — the main process asks, and it only
    asks where Electron did not use the system picker. See `askRendererForScreenSource` there.
  */
  screenSources: {
    onRequest: (listener) => window.electron.onScreenSourceRequest(listener),
    choose: (id) => window.electron.chooseScreenSource(id),
  },
});
