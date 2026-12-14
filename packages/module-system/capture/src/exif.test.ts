import { describe, expect, it } from 'vitest';

import { parseExifDate, readPhotoFacts } from './exif';

/**
 * A JPEG made of nothing but its start, one APP1 Exif segment and its end — enough for the reader,
 * which stops at the start of scan anyway. Built by hand so the test says exactly which bytes mean
 * what, in either byte order.
 */
function jpeg(opts: {
  little: boolean;
  date?: string;
  lat?: [number, number, number, 'N' | 'S'];
  lng?: [number, number, number, 'E' | 'W'];
  orientation?: number;
}) {
  const { little } = opts;
  const tiff: number[] = [];
  const u16 = (v: number) => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) =>
    little
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24]
      : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];

  type Field = { tag: number; type: number; count: number; data: number[] };
  const ifd = (fields: Field[], at: number): { bytes: number[]; size: number } => {
    const head = 2 + fields.length * 12 + 4;
    let extra: number[] = [];
    const entries: number[] = [];
    for (const f of fields) {
      entries.push(...u16(f.tag), ...u16(f.type), ...u32(f.count));
      if (f.data.length <= 4) entries.push(...f.data, ...Array(4 - f.data.length).fill(0));
      else {
        entries.push(...u32(at + head + extra.length));
        extra = [...extra, ...f.data];
      }
    }
    const bytes = [...u16(fields.length), ...entries, ...u32(0), ...extra];
    return { bytes, size: bytes.length };
  };
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const rational = (n: number[]) => n.flatMap((v) => [...u32(Math.round(v * 100)), ...u32(100)]);

  // Laid out as: header (8) · IFD0 · Exif IFD · GPS IFD. Offsets are from the TIFF header.
  const exifFields: Field[] = opts.date ? [{ tag: 0x9003, type: 2, count: 20, data: ascii(opts.date) }] : [];
  const gpsFields: Field[] = [];
  if (opts.lat)
    gpsFields.push(
      { tag: 1, type: 2, count: 2, data: ascii(opts.lat[3]) },
      { tag: 2, type: 5, count: 3, data: rational(opts.lat.slice(0, 3) as number[]) },
    );
  if (opts.lng)
    gpsFields.push(
      { tag: 3, type: 2, count: 2, data: ascii(opts.lng[3]) },
      { tag: 4, type: 5, count: 3, data: rational(opts.lng.slice(0, 3) as number[]) },
    );

  // IFD0 has a fixed shape (3 entries, nothing out of line), so its size is known before the offsets are.
  const ifd0Size = 2 + 3 * 12 + 4;
  const exifAt = 8 + ifd0Size;
  const exif = ifd(exifFields, exifAt);
  const gpsAt = exifAt + exif.size;
  const gps = ifd(gpsFields, gpsAt);
  const ifd0 = ifd(
    [
      { tag: 0x0112, type: 3, count: 1, data: u16(opts.orientation ?? 1) },
      { tag: 0x8769, type: 4, count: 1, data: u32(exifAt) },
      { tag: 0x8825, type: 4, count: 1, data: u32(gpsAt) },
    ],
    8,
  );
  tiff.push(
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...ifd0.bytes,
    ...exif.bytes,
    ...gps.bytes,
  );

  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const length = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff, ...app1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}

describe('readPhotoFacts', () => {
  it.each([true, false])('reads when and where in either byte order (little endian: %s)', (little) => {
    const facts = readPhotoFacts(
      jpeg({ little, date: '2026:12:14 09:30:05', lat: [52, 31, 12, 'N'], lng: [13, 24, 18, 'W'], orientation: 6 }),
    );
    expect(facts.takenAt).toBe(new Date(2026, 11, 14, 9, 30, 5).toISOString());
    expect(facts.place).toEqual({ lat: 52.52, lng: -13.405 });
    expect(facts.orientation).toBe(6);
  });

  it('answers nothing for what is not a JPEG, or one without EXIF', () => {
    expect(readPhotoFacts(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toEqual({});
    expect(readPhotoFacts(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toEqual({});
    expect(readPhotoFacts(new Uint8Array([]))).toEqual({});
  });

  it('leaves out a place the camera wrote as 0, 0 — no fix, not the Gulf of Guinea', () => {
    const facts = readPhotoFacts(
      jpeg({ little: true, date: '2026:01:02 03:04:05', lat: [0, 0, 0, 'N'], lng: [0, 0, 0, 'E'] }),
    );
    expect(facts.place).toBeUndefined();
    expect(facts.takenAt).toBeDefined();
  });

  it('survives a truncated file', () => {
    const whole = jpeg({ little: true, date: '2026:12:14 09:30:05', lat: [52, 31, 12, 'N'], lng: [13, 24, 18, 'E'] });
    expect(() => readPhotoFacts(whole.slice(0, 40))).not.toThrow();
  });
});

describe('parseExifDate', () => {
  it('refuses an empty camera clock', () => {
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined();
    expect(parseExifDate(undefined)).toBeUndefined();
  });
});
