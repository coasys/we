/**
 * NOT CONNECTED TO AN EXECUTOR. A preview of the identity window's guardian screens.
 *
 * `?screen=<name>` opens the window on one screen of the fixed test data
 * (`guardianTransport.notConnected.ts`), so a picture of each state can be taken. Without it the
 * window opens on choosing guardians and a person can click through. Nothing here reaches a
 * custody service, and the 12 words on the recovery screen are a plain test list.
 */
import { qrSvg } from '../../app-shell/src/shared/qrSvg';
import { createNotConnectedGuardianTransport, guardianScreens, runIdentityWindow } from '../src/index';

const screen = new URLSearchParams(location.search).get('screen');
const base = createNotConnectedGuardianTransport('choose', undefined, qrSvg);

runIdentityWindow({
  ...base,
  start: async () => guardianScreens(Date.now() / 1000, qrSvg)[screen ?? 'choose'] ?? guardianScreens(0, qrSvg).choose,
});
