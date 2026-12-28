const { contextBridge, ipcRenderer } = require('electron');

/** Listeners for the tray's "Startup settings…", and whether one came with nobody listening. */
const openSettingsListeners = new Set();
let openSettingsPending = false;
ipcRenderer.on('open-executor-settings', () => {
  if (openSettingsListeners.size === 0) openSettingsPending = true;
  for (const listener of openSettingsListeners) listener();
});

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electron', {
  getPort: () => ipcRenderer.invoke('get-port'),
  getToken: () => ipcRenderer.invoke('get-token'),
  getIsDevelopment: () => ipcRenderer.invoke('get-is-development'),
  getDevLinkLanguageBundle: () => ipcRenderer.invoke('get-dev-link-language-bundle'),
  getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
  /*
    Choosing which screen to share, on a machine whose OS has no picker of its own.

    The main process asks — see `askRendererForScreenSource` — because only it knows the ask is
    needed: with `useSystemPicker` on, the handler that sends this is not reached at all where the
    OS draws its own. Two members, one each way, and the listener hands back its own unsubscribe so
    a caller's teardown needs no knowledge of ipcRenderer.
  */
  onScreenSourceRequest: (listener) => {
    const forward = (_event, sources) => listener(sources);
    ipcRenderer.on('screen-source-request', forward);
    return () => ipcRenderer.removeListener('screen-source-request', forward);
  },
  // An empty id cancels the share, which is an answer rather than a failure.
  chooseScreenSource: (id) => ipcRenderer.send('screen-source-picked', id),

  // Account management. Every mutation is registry-only until applyAccountSelection() takes effect.
  listAccounts: () => ipcRenderer.invoke('accounts-list'),
  createAccount: () => ipcRenderer.invoke('accounts-create'),
  setAccountDisplay: (id, display) => ipcRenderer.invoke('accounts-display', id, display),
  selectAccount: (id) => ipcRenderer.invoke('accounts-select', id),
  removeAccount: (id) => ipcRenderer.invoke('accounts-remove', id),
  applyAccountSelection: () => ipcRenderer.invoke('accounts-apply'),

  // The signed-in account's servers, and which device serves it. A choice takes effect at the next
  // start of the renderer, which the connector's `choose` does by reloading.
  servers: {
    list: () => ipcRenderer.invoke('servers-list'),
    add: (server) => ipcRenderer.invoke('servers-add', server),
    remove: (address) => ipcRenderer.invoke('servers-remove', address),
    choose: (address) => ipcRenderer.invoke('servers-choose', address),
  },

  // Start the executor over (a new port and credential) and reload the window.
  canManageExecutorLogs: () => ipcRenderer.invoke('executor-can-manage-logs'),
  openExecutorLogFolder: () => ipcRenderer.invoke('executor-open-log-folder'),
  exportExecutorLogs: () => ipcRenderer.invoke('executor-export-logs'),
  restartExecutor: () => ipcRenderer.invoke('executor-restart'),
  chooseFile: (options) => ipcRenderer.invoke('executor-choose-file', options),
  // Writes the SMTP password to a fixed file in the account's data folder; resolves to its path.
  saveHostingSmtpPassword: (password) => ipcRenderer.invoke('executor-save-smtp-password', password),
  // Whether named paths exist, are files and can be read; metadata only, never contents.
  checkFiles: (files) => ipcRenderer.invoke('executor-check-files', files),

  /*
    The executor this app runs, as the app before a session reads it: starting, ready, or failed and
    why. The window opens before it is up, so it asks, hears each change, and may try a failed start
    again. `onState` hands back its own unsubscribe.
  */
  executor: {
    state: () => ipcRenderer.invoke('executor-state'),
    onState: (listener) => {
      const forward = (_event, state) => listener(state);
      ipcRenderer.on('executor-state', forward);
      return () => ipcRenderer.removeListener('executor-state', forward);
    },
    start: () => ipcRenderer.invoke('executor-start'),
    /*
      The tray's "Startup settings…": open Settings where the executor's are. An ask that comes
      before anything listens (the window loading, or the app before a session) is held and given to
      the first listener, so it is not lost.
    */
    onOpenSettings: (listener) => {
      openSettingsListeners.add(listener);
      if (openSettingsPending) {
        openSettingsPending = false;
        listener();
      }
      return () => openSettingsListeners.delete(listener);
    },
  },

  // Every download in the app: the main process asks where, and writes it. See `save-file` in main.js.
  saveFile: (file) => ipcRenderer.invoke('save-file', file),

  /*
    The custody sidecar: open its window on a change to the identity, which resolves with how the
    change ended, read its public state, and have it delete the master key of an identity this
    computer left. No word, passphrase or key comes this way. Absent on Windows, where there is no
    custody service.
  */
  custody:
    process.platform === 'win32'
      ? undefined
      : {
          open: (step) => ipcRenderer.invoke('identity-open', step),
          publicState: () => ipcRenderer.invoke('identity-public-state'),
          forgetUnlinked: () => ipcRenderer.invoke('identity-forget-unlinked'),
          // The private record, which only custody opens: a credential is public once both people
          // signed it, and the sealed text is a vouch message. No word or share key comes this way.
          record: {
            credentials: () => ipcRenderer.invoke('identity-credentials'),
            keepCredential: (sealed) => ipcRenderer.invoke('identity-keep-credential', sealed),
          },
        },
});
