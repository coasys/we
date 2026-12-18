import type { CapacitorConfig } from '@capacitor/cli';

import seedFile from '../../scripts/seed.cjs';
import { ERROR_PAGE_PATH, MIN_WEBVIEW_MAJOR } from './src/webViewFloor';

// Read by the Capacitor CLI, which runs this file under Node.
declare const process: { env: Record<string, string | undefined> };

/**
 * Whether the WebView can be inspected over DevTools (chrome://inspect, Safari's Develop menu).
 * Anyone with the phone over USB could then call the identity plugin from the page, so it is off in
 * every build unless the build was synced with `WE_MOBILE_INSPECTABLE=1`, for local work with
 * `scripts/cdp-eval.mjs`. Capacitor's own default is on for every debug build, CI's included.
 */
export const INSPECTABLE = process.env.WE_MOBILE_INSPECTABLE === '1';

/**
 * The seed's (`mobile`). `cap sync` writes both into the Android project, where
 * `android/app/build.gradle` takes the application id and the app's name from them.
 */
const app = seedFile.mobileOf(seedFile.readSeed());

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.productName,
  // WE's web build plus the app's error page: `pnpm build:web` here assembles it.
  webDir: 'www',
  // Capacitor logs every plugin call with its options in a debug build, and the identity plugin's
  // options carry the recovery words.
  loggingBehavior: 'none',
  server: {
    // The WebView's own origin is https://localhost: a secure context (WebCrypto, which Coasys
    // Connect's browser key needs), and WE's localStorage lives under it.
    androidScheme: 'https',
    // Below the WebView floor, or when WE's page fails to load. See src/webViewFloor.ts.
    errorPath: ERROR_PAGE_PATH,
  },
  android: {
    // WE reaches its executor over https/wss; a page on https://localhost never loads http.
    allowMixedContent: false,
    minWebViewVersion: MIN_WEBVIEW_MAJOR,
    webContentsDebuggingEnabled: INSPECTABLE,
  },
  ios: {
    webContentsDebuggingEnabled: INSPECTABLE,
  },
  plugins: {
    SystemBars: {
      // MainActivity keeps the WebView between the bars and above the keyboard (SafeArea.kt), on
      // every WebView. Capacitor's own handling depends on the WebView's version and on whether
      // the page declares viewport-fit=cover, which this app's pages do and WE's does not.
      insetsHandling: 'disable',
    },
  },
};

export default config;
