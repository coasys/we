import { type ErrorPageReason, WEBVIEW_STORE_URL } from '../webViewFloor';

export interface ErrorMessage {
  title: string;
  paragraphs: string[];
  action: { label: string; href: string };
}

/** What the error page says for each reason it can be showing. */
export function errorMessage(reason: ErrorPageReason, appName: string): ErrorMessage {
  if (reason.kind === 'webview-too-old') {
    return {
      title: 'Update Android System WebView',
      paragraphs: [
        `${appName} needs Android System WebView version ${reason.floor} or newer. This phone has version ${reason.version}.`,
        `After the update, open ${appName} again.`,
      ],
      action: { label: 'Update WebView', href: WEBVIEW_STORE_URL },
    };
  }
  return {
    title: `${appName} didn’t load`,
    paragraphs: [`If this keeps happening, reinstall ${appName}.`],
    action: { label: 'Try again', href: '/' },
  };
}
