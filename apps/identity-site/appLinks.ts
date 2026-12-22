/**
 * The Coasys app of this environment, as `config/<env>.json` names it (`nativeApp`), and the two files that let a phone
 * bring the answer of `/email` to it: `assetlinks.json` (Android) and `apple-app-site-association` (iOS).
 */
export interface NativeApp {
  /** The name a person reads on `/email`. */
  name: string;
  /** The app's ids, on Android and iOS alike. */
  ids: string[];
  /** The SHA-256 fingerprints of the certificates that sign each id on Android, as `keytool` writes them. */
  androidCertificates: Record<string, string[]>;
  /** The Apple Developer Team ID, or null while nobody has given it. */
  appleTeamId: string | null;
}

/** The one address that a phone hands to the app. */
export const DONE = '/email/done';
export const ASSET_LINKS = '/.well-known/assetlinks.json';
export const APPLE_ASSOCIATION = '/.well-known/apple-app-site-association';

const json = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

/**
 * The files to serve, by address, and what is missing for the rest. A file with a wrong value would be worse than none:
 * phones keep what they read for days. So a value that is not there leaves its file out, and one that cannot be right
 * stops the build.
 */
export function appLinkFiles({ ids, androidCertificates, appleTeamId }: NativeApp): {
  files: Record<string, string>;
  missing: string[];
} {
  const files: Record<string, string> = {};
  const missing: string[] = [];
  for (const [id, prints] of Object.entries(androidCertificates)) {
    if (!ids.includes(id)) throw new Error(`nativeApp: a certificate for ${id}, which is no app of this environment`);
    for (const print of prints)
      if (!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(print))
        throw new Error(`nativeApp: "${print}" is no SHA-256 fingerprint (32 pairs of capital hex digits with colons)`);
  }
  const signed = ids.filter((id) => androidCertificates[id]?.length);
  for (const id of ids)
    if (!signed.includes(id)) missing.push(`${ASSET_LINKS}: no Android certificate fingerprint for ${id}`);
  if (signed.length)
    files[ASSET_LINKS] = json(
      signed.map((id) => ({
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: id, sha256_cert_fingerprints: androidCertificates[id] },
      })),
    );
  if (!appleTeamId) missing.push(`${APPLE_ASSOCIATION}: no Apple Team ID`);
  else if (!/^[A-Z0-9]{10}$/.test(appleTeamId)) throw new Error(`nativeApp: "${appleTeamId}" is no Apple Team ID`);
  else
    files[APPLE_ASSOCIATION] = json({
      applinks: { details: [{ appIDs: ids.map((id) => `${appleTeamId}.${id}`), components: [{ '/': DONE }] }] },
    });
  return { files, missing };
}
