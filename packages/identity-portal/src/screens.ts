/**
 * The identity window's screens, as the custody service sends them (`we_custody::Screen`), and the
 * words each one says: the recovery phrase, the identity being ready, the passphrase fallback where
 * there is no keychain, linking a device from either side (a code shown, a code scanned or pasted),
 * taking, asking for, sending and sending again the master key, naming a device, unlinking one,
 * revoking one, and the 12 words typed back in: rotating the master key, restoring the identity on
 * a computer that has none, and removing the master key from this computer. The words typed are
 * never sent back: no screen after the words entry carries them, and a refused word is named by its
 * place only.
 *
 * The phone draws the same screens over its own flows (`apps/we-mobile/src/identity`), with two of its
 * own: naming the phone once its words are confirmed (`name-device`), and a make that stopped before
 * the identity was published (`make-stopped`). `noun` words each screen for the device it runs on. An
 * identity's DID shows on no screen that makes one: `identity-ready` says the device is the first.
 *
 * Pure, so the wording is tested without a window (`screens.test.ts`). `window.ts` draws them.
 */

export type Screen =
  | { screen: 'show-words'; words: string[] }
  | { screen: 'confirm-words'; positions: [number, number]; error: string | null }
  | { screen: 'set-passphrase'; error: string | null }
  | { screen: 'enter-passphrase'; error: string | null }
  /** The identity is made: the one screen that shows its DID. `note`: a later step that did not pass.
   *  `vouched`: the identity store keeps a vouch note for it. When it does not, the email check is
   *  offered (the `check-email` step). */
  | { screen: 'identity-ready'; did: string; keyId: string; vouched: boolean; note?: string | null }
  /**
   * The email check runs on the identity services' page, in the system browser. `urlOpened`: the
   * browser was asked to open it. `note`: why the check starts again. `discard`: the identity is one
   * already made here, and the window offers to discard it. The window sends `wait-email-check`.
   */
  | { screen: 'check-email-in-browser'; urlOpened: boolean; note: string | null; discard: boolean }
  /** The page was not answered in time: `open-email-page` starts the check again. */
  | { screen: 'email-check-timed-out' }
  /** The identity store keeps a vouch note for `did` now. */
  | { screen: 'email-checked'; did: string }
  /** The phone's make: the words are confirmed, and the person names this device (`name-device`). */
  | { screen: 'name-device'; name: string }
  /**
   * The phone's make stopped before the identity was published: `reason` says why. `pending`: the
   * device keeps the identity and its master key already, and Try again publishes it; otherwise Try
   * again makes it from the same words. Not a last screen.
   */
  | { screen: 'make-stopped'; reason: string; pending: boolean }
  /** `bot`, here and on the two screens after it: the offer adds a bot. */
  | { screen: 'offer'; link: string; qrSvg: string; expires: number; bot: boolean }
  | {
      screen: 'match';
      code: string;
      hint: string | null;
      canKeep: boolean;
      /** A browser is being linked (a device of kind `browser`): it never holds the master key. */
      browser?: boolean;
      ownName: boolean;
      bot: boolean;
    }
  | { screen: 'linked'; seq: number; masterSent: boolean; note: string | null; bot: boolean }
  /** Adding a host as a device: it asks for an invite, and why the last one did not work. */
  | { screen: 'cloud-invite'; host: string; address: string; error: string | null }
  /** Nothing to ask: the window sends `wait-claim`, and the host is asked to claim the offer. */
  | { screen: 'cloud-joining'; host: string; address: string }
  /** The host claimed the offer; the code shows on both sides, and the person confirms. */
  | { screen: 'cloud-match'; code: string; host: string; address: string }
  /** The key log lists the host. `active`: it serves the person now. */
  | { screen: 'cloud-added'; host: string; active: boolean }
  | { screen: 'enter-code'; error: string | null }
  /** A device of no identity yet joins one by the offer a device of the identity shows (the phone). */
  | {
      screen: 'enter-offer';
      error: string | null;
      /** The link the person gave, when the screen is shown again with an error. */
      link?: string;
    }
  | { screen: 'code-sent'; expires: number }
  | { screen: 'device-code'; code: string; qrSvg: string; expires: number }
  | {
      screen: 'device-match';
      code: string;
      did: string;
      /** This computer joins only once the person accepts the identity here too (a first run). */
      needsAccept: boolean;
      /** They did (`accept`); it waits for the other device. */
      accepted: boolean;
      /** The other device confirmed; it waits for the accept here. */
      confirmed: boolean;
      /** A warning for the person, shown above the code: something about this device they should know. */
      notice?: string;
    }
  | { screen: 'joined'; did: string; keyId: string }
  | { screen: 'master-taken'; did: string; note: string | null }
  | { screen: 'master-sent' }
  | {
      screen: 'request';
      id: string;
      kind: RequestKind;
      /** The record's name of the device that asks: any device can write it. */
      device: string;
      /** Who asks, as the key log says: its key id, its signing key's fingerprint, and a code
       *  from the request and that key, which the asking device shows too. */
      keyId: string;
      fingerprint: string;
      code: string;
      /** For `confirm-revoke`: the keys it asks to revoke, as the key log lists them. */
      targets: RevokeTarget[];
      passphrase: boolean;
      error: string | null;
    }
  | { screen: 'request-answered'; kind: RequestKind; device: string; note: string | null }
  | { screen: 'asked'; keyId: string; fingerprint: string; code: string }
  | { screen: 'rename'; keyId: string; name: string; error: string | null }
  | { screen: 'renamed'; keyId: string; name: string }
  | { screen: 'unlink-confirm'; keyId: string; passphrase: boolean; error: string | null }
  | { screen: 'unlinked'; keyId: string; seq: number }
  | {
      screen: 'revoke-confirm';
      keyId: string;
      /** The record's name of the device, when it names it. */
      name: string | null;
      /** The key log let the device keep the master key, so it may still hold a valid one. */
      mayHoldMaster: boolean;
      /** Whether "Also rotate master key" starts ticked: when the device may hold a copy. */
      rotate: boolean;
      passphrase: boolean;
      error: string | null;
    }
  | {
      screen: 'enter-words';
      purpose: WordsPurpose;
      error: string | null;
      /** The refused word's place, from 1. */
      position: number | null;
    }
  | { screen: 'restore-devices'; did: string; devices: RestoreDevice[]; note: string | null }
  | { screen: 'master-rotated'; index: number; revoked: string[]; note: string | null }
  /**
   * The master key is rotated (master `index` is current) but the devices `keyIds` are not revoked
   * yet: not a last screen. `names` are the record's names of `keyIds`, in order (null where it
   * names none). `reason` is why (the store's refusal of the time, when that was it).
   * Retrying publishes only the revoke, from a time the person may correct; `needsWords` says the 12
   * words are asked again first (a restore still holds them).
   */
  | {
      screen: 'rotated-not-revoked';
      index: number;
      keyIds: string[];
      names: Array<string | null>;
      reason: string;
      needsWords: boolean;
    }
  /** The rotation is published but this computer could not keep the new key: not a last screen. */
  | { screen: 'master-not-kept'; index: number; revoked: string[]; reason: string; note: string | null }
  /** The restore's rotation is published but this computer is not linked yet: not a last screen. */
  | { screen: 'restore-not-linked'; did: string; revoked: string[]; reason: string }
  | { screen: 'restored'; did: string; name: string; keyId: string; revoked: string[]; note: string | null }
  | { screen: 'remove-master'; error: string | null }
  | { screen: 'master-removed' }
  | { screen: 'revoked'; keyId: string; seq: number }
  | { screen: 'pending-refused'; did: string; message: string }
  | { screen: 'failed'; message: string };

/** What another device asks of the one holding the master key. */
export type RequestKind = 'send-master' | 'confirm-revoke';

/** What the 12 words are typed for: rotating the master key, restoring the identity, a revoke or an
 *  answered request that also rotates the master key. */
export type WordsPurpose = 'rotate' | 'restore' | 'revoke' | 'answer';

/** A device of the identity the words restore, ticked to lock out when it may be lost. */
export interface RestoreDevice {
  keyId: string;
  /** The record's name, when the record could be read and names it. */
  name: string | null;
  kind: string | null;
  lockOut: boolean;
}

/**
 * A key a revoke request asks to revoke (`we_custody::RevokeTarget`): its key id and its signing
 * key's fingerprint from the key log say which key goes, and `mayHoldMaster` is the log's too.
 * `recordName` is what the private record calls it, which any linked device can write: shown
 * beside the key, never instead of it.
 */
export type RevokeTarget = { keyId: string; fingerprint: string; recordName: string | null; mayHoldMaster: boolean };

/**
 * Why revoking a device the log let keep the master key does not take that key from it: `who` may
 * still hold it, and only rotating the master key stops it adding and removing devices. `fix` says
 * how to rotate it from where the person is.
 */
function mayHoldMaster(who: string, fix = 'Rotate your master key afterwards.'): string {
  return `${who} may still have your master key, and this doesn't take it back. ${fix}`;
}

/** One key of a revoke request, as its card lists it. */
export function targetLine(target: RevokeTarget): string {
  return [
    `${target.keyId} · key ${target.fingerprint}`,
    ...(target.recordName ? [`listed as “${target.recordName}”`] : []),
    ...(target.mayHoldMaster ? ['may have master key'] : []),
  ].join(' · ');
}

/** What the window sends back (`we_custody::StepInput`). */
export type StepInput =
  | { kind: 'words-written' }
  | { kind: 'words'; answers: [string, string] }
  | { kind: 'passphrase'; passphrase: string; confirm?: string }
  | { kind: 'wait-claim' }
  /** On `cloud-invite`: the invite link, or its code alone. */
  | { kind: 'invite'; code: string }
  /** On `check-email-in-browser`: held until the page is answered, whose answer is the next screen. */
  | { kind: 'wait-email-check' }
  /** On `check-email-in-browser`: open the page again. On `email-check-timed-out`: start the check again. */
  | { kind: 'open-email-page' }
  | { kind: 'confirm'; name?: string; keepMaster?: boolean; thisName?: string }
  | { kind: 'code'; code: string }
  /** The offer link or `coasys:offer:1:` string `enter-offer` was given. Not a custody step: only
   *  the phone shows `enter-offer`. */
  | { kind: 'offer'; link: string }
  | { kind: 'wait-link' }
  | { kind: 'wait-join' }
  | { kind: 'accept' }
  | { kind: 'answer'; passphrase?: string }
  | { kind: 'name'; name: string }
  /** To `name-device`: blank for the device's default name. */
  | { kind: 'name-device'; name?: string }
  | { kind: 'unlink'; passphrase?: string }
  | { kind: 'revoke'; passphrase?: string; rotate?: boolean; since?: number }
  | { kind: 'twelve-words'; words: string }
  | { kind: 'lock-out'; keyIds: string[]; name?: string; since?: number }
  | { kind: 'retry-revoke'; since?: number }
  | { kind: 'remove' }
  | { kind: 'discard' }
  | { kind: 'try-again' };

/** "4:52" — how long an offer still works. */
export function remaining(expires: number, nowSeconds: number): string {
  const left = Math.max(0, Math.floor(expires - nowSeconds));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/** What the identity's state says of the email check, where the window shows the identity. */
export function vouchedLine(vouched: boolean): string {
  return vouched
    ? 'Email checked: the identity store records that a person made this identity.'
    : 'Email not checked. You can check it later in Settings → Security.';
}

/**
 * The time a "lost or stolen" key stopped being trusted, in ms since the epoch, from the picker's
 * value (`2026-11-21T09:30`, the person's local time). `undefined` for an empty field: now, which
 * the custody service reads as no `since` at all. `null` for a time the person did not finish
 * (`badInput`: the picker then reports an empty value) or that does not parse: never sent as now,
 * because a revocation cannot be redone.
 */
export function sinceMs(picked: string, badInput = false): number | undefined | null {
  if (badInput) return null;
  if (!picked) return undefined;
  const at = new Date(picked).getTime();
  return Number.isFinite(at) ? at : null;
}

/** "01" … "12", as the words grid numbers them. */
export function wordNumber(i: number): string {
  return String(i + 1).padStart(2, '0');
}

/** Whether word field `i` (from 0) is the one refused at `position` (from 1, or none). */
export function refusedField(position: number | null, i: number): boolean {
  return position === i + 1;
}

/**
 * Where a pasted phrase goes when pasted into word field `at` (from 0): each word to the field it
 * fills, from that field on, stopping at the twelfth. A single word is the browser's to paste.
 */
export function spreadWords(pasted: string, at: number): Array<[number, string]> {
  const words = pasted.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return [];
  return words.slice(0, 12 - at).map((word, i) => [at + i, word]);
}

/** What the device the window runs on is called on its screens. */
export type DeviceNoun = 'computer' | 'phone';

/**
 * Whether the device's custody can revoke a key from a time the person picks. A phone's cannot: it
 * revokes from now, so its screens ask for no time rather than take one and drop it.
 */
export function canDateRevocation(noun: DeviceNoun): boolean {
  return noun === 'computer';
}

/** How many devices a lock-out took, said without their key ids: the person ticked them a moment ago. */
function devices(count: number): string {
  return count === 1 ? '1 device' : `${count} devices`;
}

/**
 * The lead of each screen: its title and the sentence under it. `noun` is what this device is
 * where a screen speaks of it while it joins an identity, which a phone does too.
 */
export function heading(screen: Screen, noun: DeviceNoun = 'computer'): { title: string; lead: string } {
  switch (screen.screen) {
    case 'show-words':
      return {
        title: 'Save your recovery phrase',
        lead: 'Write down these 12 words in order. Only you see them, and only now.',
      };
    case 'confirm-words':
      return {
        title: 'Confirm your recovery phrase',
        lead: `Enter words ${screen.positions[0]} and ${screen.positions[1]}.`,
      };
    case 'set-passphrase':
      return {
        title: 'Create a passphrase',
        lead: "It protects your master key on this computer. You'll enter it each time you link or remove a device.",
      };
    case 'enter-passphrase':
      return {
        title: 'Unlock master key',
        lead: 'Enter your passphrase to approve this change.',
      };
    case 'identity-ready':
      return {
        title: 'Identity created',
        // Only a warning the later steps left (the device list was not saved) leads; nothing else to say.
        lead: screen.note ?? '',
      };
    case 'check-email-in-browser':
      return {
        title: 'Check your email in the browser',
        lead: 'Finish the check on the email page in your browser, then come back here.',
      };
    case 'email-check-timed-out':
      return {
        title: 'The check timed out',
        lead: "You didn't finish the check in 30 minutes. Start again to get a new page.",
      };
    case 'email-checked':
      return {
        title: 'Your email is checked',
        lead: 'The identity store now records that a person made this identity.',
      };
    case 'name-device':
      return {
        title: `Name this ${noun}`,
        lead: 'Your devices list it by this name. Only your devices can see it.',
      };
    case 'make-stopped':
      return screen.pending
        ? {
            title: 'Identity not published yet',
            lead: `${screen.reason} Your identity and master key are saved on this ${noun}. Try again to publish it. You don't need your recovery phrase. To publish it later, choose Create new identity.`,
          }
        : {
            title: 'Identity not created',
            lead: `${screen.reason} Nothing was published. Try again. Your recovery phrase stays the same.`,
          };
    case 'cloud-invite':
      return {
        title: `${screen.host} asks for an invite`,
        lead: `Paste the invite link, or its code, that the host gave you. You opened ${screen.address}.`,
      };
    case 'cloud-joining':
      return {
        title: `Join ${screen.host}`,
        lead: `The host at ${screen.address} sets up your space on its computer. This takes a moment.`,
      };
    case 'cloud-match':
      return {
        title: `Add ${screen.host}?`,
        lead: `Check that the code matches the one the host at ${screen.address} shows. Your master key stays on your own devices.`,
      };
    case 'cloud-added':
      return {
        title: `${screen.host} added`,
        lead: screen.active
          ? 'The host serves you now.'
          : "We couldn't confirm the host is ready. Check Settings > Devices later.",
      };
    case 'offer':
      return screen.bot
        ? {
            title: 'Add a bot',
            lead: 'Copy the link and give it to your bot. It works once.',
          }
        : {
            title: 'Link a host or phone',
            lead: 'Scan the code with your phone, or copy the link and give it to your host. It works once.',
          };
    case 'match':
      return screen.bot
        ? {
            title: screen.hint ? `Add ${screen.hint}?` : 'Add this bot?',
            lead: 'Check that the code matches the one your bot shows.',
          }
        : {
            title: screen.hint ? `Link ${screen.hint}?` : screen.browser ? 'Link this browser?' : 'Link this device?',
            lead: screen.browser
              ? 'Check that the code matches in the browser. It signs in as you, and it never holds your master key.'
              : 'Check that the code matches on both devices.',
          };
    case 'linked':
      return {
        title: screen.bot ? 'Bot added' : 'Device linked',
        lead: [
          `It's entry #${screen.seq} in your key log.`,
          ...(screen.masterSent ? ['It gets the master key the next time it unlocks.'] : []),
          ...(screen.note ? [screen.note] : []),
        ].join(' '),
      };
    case 'enter-code':
      return {
        title: 'Enter link',
        lead: 'On the new device, choose Link to another device. Copy the link it shows and paste it here.',
      };
    case 'enter-offer':
      return {
        title: `Link this ${noun}`,
        lead: 'On your computer, go to Settings > Devices, choose Link a host or phone and scan the code it shows.',
      };
    case 'code-sent':
      return {
        title: 'Waiting for your device',
        lead: 'When the new device answers, both devices show the same code.',
      };
    case 'device-code':
      return {
        title: `Link this ${noun}`,
        lead: 'On your other device, go to Settings > Devices, choose Enter link and paste this link.',
      };
    case 'device-match':
      return deviceMatch(screen, noun);
    case 'joined':
      return {
        title: `This ${noun} is linked`,
        lead: "It doesn't have the master key, so it can't add or remove devices.",
      };
    case 'master-taken':
      return {
        title: `This ${noun} has the master key`,
        lead: ['It can now add and remove devices.', ...(screen.note ? [screen.note] : [])].join(' '),
      };
    case 'master-sent':
      return { title: 'Master key sent', lead: 'Your other device gets it the next time it unlocks.' };
    case 'request':
      return screen.kind === 'send-master'
        ? {
            title: `Send master key to ${screen.keyId}?`,
            lead: `Listed as “${screen.device}”. Check that the device shows the same code and key. With the master key, it can add and remove devices. Send it only if you asked for it on that device.`,
          }
        : revokeRequest(screen);
    case 'request-answered':
      return screen.kind === 'send-master'
        ? {
            title: 'Master key sent',
            lead: [`${screen.device} gets it the next time it unlocks.`, ...(screen.note ? [screen.note] : [])].join(
              ' ',
            ),
          }
        : {
            title: 'Devices removed',
            lead: [`${screen.device} asked for this.`, ...(screen.note ? [screen.note] : [])].join(' '),
          };
    case 'asked':
      return {
        title: 'Master key requested',
        lead: 'On a device that has it, go to Settings > Devices and review the request. Check that it shows this code. Then choose Accept master key here.',
      };
    case 'rename':
      return { title: 'Rename device', lead: 'Only your devices can see this name.' };
    case 'renamed':
      return { title: `Renamed to ${screen.name}`, lead: 'All your devices show the new name.' };
    case 'unlink-confirm':
      return {
        title: `Unlink ${screen.keyId}?`,
        lead: "Do this for a device you replaced or no longer use. It can't act as you after this entry in your key log, and what it did before stays yours. A computer that's offline learns this when it reconnects.",
      };
    case 'unlinked':
      return { title: 'Device unlinked', lead: `It's entry #${screen.seq} in your key log.` };
    case 'revoke-confirm':
      return {
        title: `Revoke ${screen.name || screen.keyId}?`,
        lead: [
          "Do this for a device that was lost or stolen. It loses access to your identity and can't be linked again.",
          canDateRevocation(noun)
            ? 'Say since when it was missing: anything from it that arrives from then on may no longer show as yours, even if it was made earlier.'
            : 'It is revoked from now: anything from it that arrives from now on may no longer show as yours, even if it was made earlier. To revoke it from an earlier time, do it on a computer instead.',
          "A computer that's offline learns this when it reconnects.",
          ...(screen.mayHoldMaster
            ? [mayHoldMaster('This device', 'Rotate your master key to stop it adding and removing devices.')]
            : []),
        ].join(' '),
      };
    case 'enter-words':
      return wordsHeading(screen.purpose, noun);
    case 'restore-devices':
      return {
        title: 'Remove lost devices',
        lead: [
          `Select each device you lost or no longer use. Your master key is rotated, and this ${noun} gets the new one.`,
          canDateRevocation(noun)
            ? 'Say since when they were missing: anything from them that arrives from then on may no longer show as yours, even if it was made earlier.'
            : `They are removed from now: anything from them that arrives from now on may no longer show as yours, even if it was made earlier. This ${noun} can't set an earlier time.`,
          ...(screen.note ? [screen.note] : []),
        ].join(' '),
      };
    case 'master-rotated':
      return {
        title: 'Master key rotated',
        lead: [
          `This ${noun} has the new master key. The old one no longer works on any device.`,
          ...(screen.revoked.length ? [`Also removed: ${devices(screen.revoked.length)}.`] : []),
          ...(screen.note ? [screen.note] : []),
        ].join(' '),
      };
    case 'master-not-kept':
      return {
        title: 'New master key not saved',
        lead: [
          `Your master key was rotated and the old one no longer works, but this ${noun} couldn't save the new one. ${screen.reason}`,
          ...(screen.revoked.length ? [`Also removed: ${devices(screen.revoked.length)}.`] : []),
          ...(screen.note ? [screen.note] : []),
          `Enter your recovery phrase again to rotate it to one this ${noun} saves.`,
        ].join(' '),
      };
    case 'restore-not-linked':
      return {
        title: `This ${noun} isn't linked yet`,
        lead: [
          `Your identity was restored and your master key rotated. ${screen.reason}`,
          ...(screen.revoked.length ? [`Removed: ${devices(screen.revoked.length)}.`] : []),
          `Try again to link this ${noun}. You don't need your recovery phrase again.`,
        ].join(' '),
      };
    case 'restored':
      return {
        title: 'Identity restored',
        lead: [
          `This ${noun} is linked as ${screen.name} and has the new master key.`,
          ...(screen.revoked.length ? [`Removed: ${devices(screen.revoked.length)}.`] : []),
          ...(screen.note ? [screen.note] : []),
        ].join(' '),
      };
    case 'remove-master':
      return {
        title: 'Remove master key from this computer?',
        lead: 'This computer stays linked. Your other devices with the master key, and your recovery phrase, can still add and remove devices.',
      };
    case 'master-removed':
      return {
        title: 'Master key removed',
        lead: 'This computer stays linked. To add or remove devices, use a device with the master key or your recovery phrase.',
      };
    case 'rotated-not-revoked': {
      const one = screen.keyIds.length === 1;
      const who = screen.keyIds.map((id, i) => screen.names[i] || id).join(', ');
      return {
        title: one ? 'Device not revoked yet' : 'Devices not revoked yet',
        lead: [
          `Your master key was rotated (master #${screen.index}), but ${who} ${one ? 'is' : 'are'} not revoked yet. ${screen.reason}`,
          screen.needsWords
            ? 'Try again to revoke now. You will enter your recovery phrase.'
            : 'Try again to revoke now.',
          `Closing this window ends the retry. ${one ? 'The device stays' : 'The devices stay'} unlinked. To revoke ${one ? 'it' : 'them'} later, use Devices > Revoke with "Also rotate master key" unticked.`,
        ].join(' '),
      };
    }
    case 'revoked':
      return { title: 'Device revoked', lead: `It's entry #${screen.seq} in your key log.` };
    case 'pending-refused':
      return {
        title: "Couldn't publish your identity",
        lead: `${screen.message} Trying again won't help. Discard it to stop trying. This computer then makes a new identity if it can. The old master key stays on this computer.`,
      };
    case 'failed':
      return { title: 'Something went wrong', lead: screen.message };
  }
}

/** The words entry's lead, by what the words are for. */
function wordsHeading(purpose: WordsPurpose, noun: DeviceNoun): { title: string; lead: string } {
  const type = 'Enter your 12 words in order.';
  switch (purpose) {
    case 'rotate':
      return {
        title: 'Rotate master key',
        lead: `${type} This ${noun} gets the new master key, and the old one stops working on every device. The new key comes from the same 12 words, so this locks out stolen copies of the key but not someone who has your words.`,
      };
    case 'restore':
      return {
        title: 'Restore with recovery phrase',
        lead: `${type} This ${noun} is then linked to your identity.`,
      };
    case 'revoke':
    case 'answer':
      return {
        title: 'Enter recovery phrase',
        lead: `This also rotates your master key. ${type}`,
      };
  }
}

/**
 * The new device's code card. Where this device joins only once the person accepts the identity
 * here too, it asks whether this is their identity, then waits for the other device.
 */
function deviceMatch(
  screen: Extract<Screen, { screen: 'device-match' }>,
  noun: DeviceNoun,
): { title: string; lead: string } {
  if (!screen.needsAccept) {
    return {
      title: 'Check the code',
      lead: 'If it matches the code on your other device, confirm there.',
    };
  }
  if (screen.accepted) {
    return {
      title: 'Confirm on your other device',
      lead: `This ${noun} is linked once you confirm there too.`,
    };
  }
  return {
    title: 'Is this your identity?',
    lead: screen.confirmed
      ? 'Your other device confirmed. If the code matches, confirm here too.'
      : 'If the code matches your other device, confirm on both.',
  };
}

/** What the code card says under the identity while it waits, if anything. */
export function deviceMatchNote(screen: Extract<Screen, { screen: 'device-match' }>): string | null {
  if (!screen.needsAccept) return 'Waiting for your other device…';
  if (screen.accepted) return 'Waiting for your other device…';
  return screen.confirmed ? null : 'Waiting for both devices…';
}

/**
 * What the code card does: whether it waits for the join (`wait-join`) and whether it offers
 * “Confirm” (`accept`). After an accept, the accept itself waits for the join: the
 * custody service answered the wait that was out with the accepted card, so no other is asked for.
 */
export function deviceMatchActions(screen: Extract<Screen, { screen: 'device-match' }>): {
  wait: boolean;
  accept: boolean;
} {
  return { wait: !screen.accepted, accept: screen.needsAccept && !screen.accepted };
}

/**
 * A revoke request's card: who asks and which keys go, each by the key log's key id and fingerprint,
 * never by the record's names; and which of them may still hold a valid master key, as the log says.
 */
function revokeRequest(screen: Extract<Screen, { screen: 'request' }>): { title: string; lead: string } {
  const holders = screen.targets.filter((t) => t.mayHoldMaster).map((t) => t.keyId);
  return {
    title: `Remove ${screen.targets.map((t) => t.keyId).join(', ')}?`,
    lead: [
      `Asked by ${screen.keyId}, listed as “${screen.device}”. Check that it shows the same code and key.`,
      'Removed devices lose access to your identity for good.',
      ...(holders.length ? [mayHoldMaster(holders.join(', '))] : []),
      'Remove only if you asked for this on that device.',
    ].join(' '),
  };
}

/** Whether the screen is the step's last: the window offers Done and closes. */
export function isLast(screen: Screen): boolean {
  return [
    'identity-ready',
    'cloud-added',
    'email-checked',
    'linked',
    'unlinked',
    'revoked',
    'joined',
    'master-taken',
    'master-sent',
    'request-answered',
    'asked',
    'renamed',
    'master-rotated',
    'restored',
    'master-removed',
    'failed',
  ].includes(screen.screen);
}

/**
 * `call`, never twice at once: asked again while a call is out, it answers that call rather than
 * making another. Cancel goes through it, so a double click sends one cancel: a second one would
 * reach a custody service the first had already ended, and close a window that should show its
 * answer (a new device that had joined).
 */
export function oneAtATime<T>(call: () => Promise<T>): () => Promise<T> {
  let out: Promise<T> | null = null;
  return () =>
    (out ??= call().finally(() => {
      out = null;
    }));
}

/**
 * `call`, as soon as the screen is blank: `blank` empties it, and `call` is handed `painted`'s
 * promise of the frame that shows it so. Cancel and Done go through it. The host ends the step at
 * once, whether or not a frame comes (a cancel must stop the work of a page in the background); on
 * the phone it waits for that frame before it clears the mark that keeps the window out of
 * screenshots, for the words must be off the screen before the mark goes.
 */
export async function blankThen<T>(
  blank: () => void,
  painted: () => Promise<void>,
  call: (drawn: Promise<void>) => Promise<T>,
): Promise<T> {
  blank();
  return call(painted());
}

/** What [`painted`] reads of the page: whether it is hidden, and its frames. */
export interface PageFrames {
  hidden(): boolean;
  /** Calls `then` once, when the page is shown again. */
  shown(then: () => void): void;
  frame(then: () => void): void;
}

/**
 * Resolves once a frame after this one is drawn. No time stands in for the frame: until it comes
 * the old screen may still be the one shown, however slow the page is, so what waits for this (the
 * phone's screenshot protection) stays as it is. Never while the page is hidden: a hidden page
 * draws no frame. It waits until the page is shown and starts again.
 */
export function painted(page: PageFrames): Promise<void> {
  return new Promise((resolve) => {
    const start = () => {
      if (page.hidden()) return page.shown(start);
      // The second callback runs in the frame after the one that drew the blank screen.
      page.frame(() => page.frame(end));
    };
    const end = () => {
      if (page.hidden()) return page.shown(start);
      resolve();
    };
    start();
  });
}

/**
 * Which answer still belongs on screen. The window marks each screen it draws and each step it sends;
 * a wait for what the other device does next takes `hold()` when it is sent, and its answer is drawn
 * only while that holds. An accept sent while a wait for the join is out answers the join itself, and
 * the two answers can arrive in either order: the wait's, drawn after it, would put the screen that
 * started it back over the join. A cancel marks too, so the late answer of a step it cancelled (a proof
 * of work it stopped, a wait it ended) is not drawn over the screen the cancel leaves.
 */
export function screenTurns(): { mark(): void; hold(): () => boolean } {
  let turn = 0;
  return {
    mark: () => void (turn += 1),
    hold: () => {
      const at = turn;
      return () => turn === at;
    },
  };
}
