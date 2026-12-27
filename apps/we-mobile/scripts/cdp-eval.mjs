#!/usr/bin/env node
/**
 * Evaluates an expression in the app's WebView over the DevTools protocol and prints the result as
 * JSON. How the app is driven on an emulator or a USB phone without tapping: reading what WE shows,
 * or filling the connection choice's fields in a scripted run.
 *
 *   node scripts/cdp-eval.mjs "location.href"
 *   node scripts/cdp-eval.mjs --page error.html "document.body.innerText"
 *   node scripts/cdp-eval.mjs --app org.coasys.app "location.href"
 *
 * Needs `adb` on PATH and a build synced with `WE_MOBILE_INSPECTABLE=1` (capacitor.config.ts). It
 * forwards a local port to the WebView's DevTools socket of the app `--app` names (default: the
 * debug build of the universe's `mobile.appId`, e.g. `org.coasys.app.dev.debug`), picks the page whose URL contains `--page` (default: the
 * first), and runs the expression inside an async function.
 */
import { execFileSync } from 'node:child_process';

import seedFile from '../../../scripts/seed.cjs';

const args = process.argv.slice(2);
let pageFilter = '';
let appId = `${seedFile.mobileOf(seedFile.readSeed()).appId}.debug`;
while (args[0] === '--page' || args[0] === '--app') {
  if (args[0] === '--page') pageFilter = args[1];
  else appId = args[1];
  args.splice(0, 2);
}
const expression = args.join(' ');
if (!expression) {
  console.error('usage: cdp-eval.mjs [--app <package>] [--page <url part>] <expression>');
  process.exit(2);
}

const sockets = execFileSync('adb', ['shell', 'cat', '/proc/net/unix'], { encoding: 'utf8' }).match(
  /webview_devtools_remote_\d+/g,
);
// `pidof` exits non-zero when the app isn't running; that is the error below, not a throw here.
let pid = '';
try {
  pid = execFileSync('adb', ['shell', 'pidof', appId], { encoding: 'utf8' }).trim();
} catch {}
// Other apps' WebViews have sockets too; the app's is named by its pid.
const socket = pid && sockets?.find((s) => s === `webview_devtools_remote_${pid}`);
if (!socket)
  throw new Error(
    `No WebView DevTools socket for ${appId}: is the app running, synced with WE_MOBILE_INSPECTABLE=1? (--app picks another package)`,
  );
const port = 9333;
execFileSync('adb', ['forward', `tcp:${port}`, `localabstract:${socket}`]);

const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === 'page' && p.url.includes(pageFilter));
if (!page) throw new Error(`No page matching "${pageFilter}": ${pages.map((p) => p.url).join(', ')}`);

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});
const reply = await new Promise((resolve) => {
  ws.onmessage = (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id === 1) resolve(msg);
  };
  ws.send(
    JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: {
        expression: `(async () => { return (${expression}); })()`,
        awaitPromise: true,
        returnByValue: true,
      },
    }),
  );
});
ws.close();
if (reply.result?.exceptionDetails) {
  console.error(JSON.stringify(reply.result.exceptionDetails, null, 2));
  process.exit(1);
}
console.log(JSON.stringify(reply.result?.result?.value, null, 2));
