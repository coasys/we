/** Decode a file-storage resolved value into a plain string.
 * resolveLanguage always converts stored blobs to "data:<mime>;base64,<b64>" strings. */
export function decodeFileAsString(data: string | null | undefined): string {
  if (typeof data !== 'string' || !data.startsWith('data:') || !data.includes(';base64,')) return '';
  try {
    const binary = atob(data.split(';base64,')[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

/** Decode a file-storage resolved value into a parsed object */
export function decodeFileAsJson(data: string | null | undefined): Record<string, unknown> {
  const raw = decodeFileAsString(data);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Encode a JSON value as the FileData a file-storage property is written with — the inverse of
 * {@link decodeFileAsJson}, UTF-8-safe (TextEncoder before btoa, so non-ASCII survives).
 */
export function encodeJsonFileData(
  value: unknown,
  name: string,
): { data_base64: string; name: string; file_type: string } {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return { data_base64: btoa(binary), name, file_type: 'application/json' };
}

/**
 * The JSON a file property holds, however it arrives: resolved to a `data:` URI (how the app reads
 * it), as the FileData it was written with (how a backend that keeps files inline gives it back), as
 * the JSON text, or already parsed. `undefined` when there is nothing readable.
 */
export function decodeJsonFile(value: unknown): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('data:')) {
      const marker = value.indexOf(';base64,');
      return marker < 0 ? undefined : json(fromBase64(value.slice(marker + ';base64,'.length)));
    }
    return json(value);
  }
  if (value && typeof value === 'object' && typeof (value as { data_base64?: unknown }).data_base64 === 'string') {
    return json(fromBase64((value as { data_base64: string }).data_base64));
  }
  return value;
}

function fromBase64(base64: string): string | undefined {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return undefined;
  }
}

function json(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
