/**
 * A theme's two files — its overrides and its CSS — as a theme record holds them. Every write of a
 * theme record goes through here, so the encoding is written once.
 */
import { asFileField } from '@we/entities';

function encodeToFileData(content: string, name: string, mimeType: string) {
  const bytes = new TextEncoder().encode(content);
  let binary = '';
  // In slices: a theme carrying its fonts is longer than one call's argument list may be.
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return { data_base64: btoa(binary), name, file_type: mimeType };
}

/** The overrides and the CSS as stored files, each null when there is none. */
export const themeFiles = (overrides: string | null | undefined, css: string | null | undefined) => ({
  overrides: overrides ? asFileField(encodeToFileData(overrides, 'overrides.json', 'application/json')) : null,
  css: css ? asFileField(encodeToFileData(css, 'theme.css', 'text/css')) : null,
});
