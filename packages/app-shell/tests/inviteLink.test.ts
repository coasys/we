/**
 * The host invite link rule, in both directions.
 *
 * What the parser declines is the security story: a link names a host, and joining makes that host
 * a device of the person. A link the app hands out that it would itself refuse is a bug that shows
 * up in somebody else's browser.
 */
import { buildInviteLink, parseInviteLink } from '@shared/connect/inviteLink';
import { describe, expect, it } from 'vitest';

const SITE = 'https://dev.coasys.id';
const HOST = 'https://host.example.org';
const SECRET = 'aB3_-xyZ09';
const link = `${SITE}/invite#host=${HOST}&secret=${SECRET}`;

describe('parseInviteLink', () => {
  it('reads host and secret from the fragment', () => {
    expect(parseInviteLink(link)).toEqual({ hostUrl: HOST, secret: SECRET });
  });

  it('reads a link with spaces around it and an escaped host', () => {
    expect(parseInviteLink(`  ${SITE}/invite#host=${encodeURIComponent(HOST)}&secret=${SECRET}\n`)).toEqual({
      hostUrl: HOST,
      secret: SECRET,
    });
  });

  it('keeps only the origin of the host', () => {
    expect(parseInviteLink(`${SITE}/invite#host=${HOST}/some/path?x=1&secret=${SECRET}`)).toEqual({
      hostUrl: HOST,
      secret: SECRET,
    });
  });

  it('refuses the query form', () => {
    expect(parseInviteLink(`${SITE}/invite?host=${HOST}#${SECRET}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite?host=${HOST}&secret=${SECRET}`)).toBeNull();
    // A query beside a good fragment is not a way to name a second host.
    expect(parseInviteLink(`${SITE}/invite?host=https://evil.example#host=${HOST}&secret=${SECRET}`)).toBeNull();
  });

  it('refuses a link missing the host or the secret', () => {
    expect(parseInviteLink(`${SITE}/invite#secret=${SECRET}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=${HOST}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=${HOST}&secret=`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite`)).toBeNull();
  });

  it('refuses a secret that is not base64url', () => {
    expect(parseInviteLink(`${SITE}/invite#host=${HOST}&secret=a b`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=${HOST}&secret=${'a'.repeat(513)}`)).toBeNull();
  });

  it('refuses a host that is plain http on a public name, or has credentials', () => {
    expect(parseInviteLink(`${SITE}/invite#host=http://host.example.org&secret=${SECRET}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=https://user:pw@host.example.org&secret=${SECRET}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=ws://host.example.org&secret=${SECRET}`)).toBeNull();
    expect(parseInviteLink(`${SITE}/invite#host=not a url&secret=${SECRET}`)).toBeNull();
  });

  it('accepts plain http on this computer, for a host being tried out', () => {
    expect(parseInviteLink(`${SITE}/invite#host=http://localhost:12000&secret=${SECRET}`)).toEqual({
      hostUrl: 'http://localhost:12000',
      secret: SECRET,
    });
  });

  it('refuses text that is not an invite link', () => {
    expect(parseInviteLink('')).toBeNull();
    expect(parseInviteLink('host.example.org')).toBeNull();
    expect(parseInviteLink(HOST)).toBeNull();
    expect(parseInviteLink(`${SITE}/join/abc#host=${HOST}&secret=${SECRET}`)).toBeNull();
    expect(parseInviteLink(`ftp://x.example/invite#host=${HOST}&secret=${SECRET}`)).toBeNull();
  });
});

describe('buildInviteLink', () => {
  const ok = { siteOrigin: SITE, hostUrl: HOST, secret: SECRET };

  it('writes the agreed form', () => {
    expect(buildInviteLink(ok)).toBe(link);
  });

  it('round-trips through the parser', () => {
    expect(parseInviteLink(buildInviteLink(ok))).toEqual({ hostUrl: HOST, secret: SECRET });
  });

  it('keeps only origins, and drops a trailing slash or path', () => {
    expect(buildInviteLink({ ...ok, siteOrigin: `${SITE}/`, hostUrl: `${HOST}/x` })).toBe(link);
  });

  it('has nothing to offer when a part is missing', () => {
    expect(buildInviteLink({ ...ok, siteOrigin: undefined })).toBe('');
    expect(buildInviteLink({ ...ok, hostUrl: '' })).toBe('');
    expect(buildInviteLink({ ...ok, secret: undefined })).toBe('');
    expect(buildInviteLink({ ...ok, secret: 'a b' })).toBe('');
  });

  it('refuses a loopback or non-https host', () => {
    expect(buildInviteLink({ ...ok, hostUrl: 'https://localhost:12000' })).toBe('');
    expect(buildInviteLink({ ...ok, hostUrl: 'https://127.0.0.1' })).toBe('');
    expect(buildInviteLink({ ...ok, hostUrl: 'http://host.example.org' })).toBe('');
    expect(buildInviteLink({ ...ok, hostUrl: 'not a url' })).toBe('');
  });

  it('refuses a loopback or non-https identity site', () => {
    expect(buildInviteLink({ ...ok, siteOrigin: 'http://localhost:5173' })).toBe('');
    expect(buildInviteLink({ ...ok, siteOrigin: 'http://dev.coasys.id' })).toBe('');
  });
});
