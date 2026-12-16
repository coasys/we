/**
 * When and where a photo was taken, read from its EXIF.
 *
 * A JPEG keeps both in an APP1 segment near its start: `DateTimeOriginal` in the Exif sub-directory,
 * and latitude and longitude in the GPS one. Reading those two needs a hundred lines, not a library,
 * so the module carries none — every EXIF library worth having reads a hundred other tags and
 * formats this never asks about.
 *
 * Only JPEG. A HEIC from an iPhone keeps EXIF inside an ISO box structure; phones hand a browser a
 * JPEG when a page asks for a photo, so the case that matters is covered, and a HEIC chosen from files
 * simply arrives without a time or place rather than failing.
 *
 * EXIF writes its time without an offset. It is read here as the device's local time, which is right
 * for a photo just taken and the best guess for one brought in.
 */

/** What a photo says about itself. Either may be missing. */
export interface PhotoFacts {
  /** When it was taken, as an ISO string. */
  takenAt?: string;
  /** Where, in decimal degrees. */
  place?: { lat: number; lng: number };
  /** The EXIF orientation, 1–8, when it is not upright (1). */
  orientation?: number;
}

const TAG_ORIENTATION = 0x0112;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATE_ORIGINAL = 0x9003;
const TAG_DATE = 0x0132;
const GPS_LAT_REF = 0x0001;
const GPS_LAT = 0x0002;
const GPS_LNG_REF = 0x0003;
const GPS_LNG = 0x0004;

/** The bytes a type takes, by EXIF type number. */
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

interface Entry {
  type: number;
  count: number;
  /** Where the value starts: in the entry itself when it fits in four bytes, else at its offset. */
  at: number;
}

/** Reads what a JPEG says about when and where it was taken. Answers `{}` for anything it cannot read. */
export function readPhotoFacts(bytes: ArrayBuffer | Uint8Array): PhotoFacts {
  try {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const tiff = findExif(view);
    return tiff === null ? {} : readTiff(view, tiff);
  } catch {
    return {};
  }
}

/** The offset of the TIFF header inside the APP1 Exif segment, or null. */
function findExif(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    // Start of scan: the image data begins, and no metadata comes after it.
    if (marker === 0xda) return null;
    const length = view.getUint16(at + 2);
    if (marker === 0xe1 && at + 10 <= view.byteLength && view.getUint32(at + 4) === 0x45786966 /* "Exif" */) {
      return at + 10;
    }
    at += 2 + length;
  }
  return null;
}

function readTiff(view: DataView, tiff: number): PhotoFacts {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);

  const entries = (ifd: number): Map<number, Entry> => {
    const out = new Map<number, Entry>();
    const start = tiff + ifd;
    if (start + 2 > view.byteLength) return out;
    const n = u16(start);
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12;
      if (e + 12 > view.byteLength) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      out.set(u16(e), { type, count, at: size <= 4 ? e + 8 : tiff + u32(e + 8) });
    }
    return out;
  };
  const ascii = (entry: Entry | undefined) => {
    if (!entry) return undefined;
    let s = '';
    for (let i = 0; i < entry.count && entry.at + i < view.byteLength; i++) {
      const c = view.getUint8(entry.at + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const rationals = (entry: Entry | undefined) => {
    if (!entry || entry.type !== 5) return undefined;
    const out: number[] = [];
    for (let i = 0; i < entry.count; i++) {
      const d = u32(entry.at + i * 8 + 4);
      out.push(d === 0 ? 0 : u32(entry.at + i * 8) / d);
    }
    return out;
  };

  const facts: PhotoFacts = {};
  const root = entries(u32(tiff + 4));
  const orientation = root.get(TAG_ORIENTATION);
  if (orientation) {
    const value = u16(orientation.at);
    if (value > 1 && value <= 8) facts.orientation = value;
  }

  const exifIfd = root.get(TAG_EXIF_IFD);
  const exif = exifIfd ? entries(u32(exifIfd.at)) : new Map<number, Entry>();
  const when = parseExifDate(ascii(exif.get(TAG_DATE_ORIGINAL)) ?? ascii(root.get(TAG_DATE)));
  if (when) facts.takenAt = when;

  const gpsIfd = root.get(TAG_GPS_IFD);
  if (gpsIfd) {
    const gps = entries(u32(gpsIfd.at));
    const lat = degrees(rationals(gps.get(GPS_LAT)), ascii(gps.get(GPS_LAT_REF)));
    const lng = degrees(rationals(gps.get(GPS_LNG)), ascii(gps.get(GPS_LNG_REF)));
    if (lat !== undefined && lng !== undefined && !(lat === 0 && lng === 0)) facts.place = { lat, lng };
  }
  return facts;
}

/** Degrees, minutes and seconds with their hemisphere, as signed decimal degrees to six places. */
function degrees(dms: number[] | undefined, ref: string | undefined): number | undefined {
  if (!dms || dms.length < 3) return undefined;
  const value = dms[0] + dms[1] / 60 + dms[2] / 3600;
  const signed = ref === 'S' || ref === 'W' ? -value : value;
  return Math.round(signed * 1e6) / 1e6;
}

/** `2026:12:14 09:30:05` read as local time, as ISO. */
export function parseExifDate(text: string | undefined): string | undefined {
  const m = text && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) return undefined;
  const date = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(date.getTime()) || +m[1] < 1900 ? undefined : date.toISOString();
}
