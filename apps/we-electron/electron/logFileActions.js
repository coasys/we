/** Native menu/tray actions have no renderer error line. Cancellation resolves silently. */
export async function runLogFileAction(action, dialog, log = console.error) {
  try {
    await action();
  } catch (error) {
    log(error);
    dialog.showErrorBox('Could not access executor logs', error instanceof Error ? error.message : String(error));
  }
}
