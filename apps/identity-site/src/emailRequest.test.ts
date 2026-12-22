import { describe, expect, it } from 'vitest';

import { emailAnswer, readEmailRequest } from './emailRequest';

const DID = 'did:scid:coasys:1:QmRr6vq8rZSbrmxT9tpkFVuB3j4zt4vZTuJWMRbRNCPi2c';
const STATE = 'c3RhdGUtb2YtdGhlLWFwcA';
const LINKS = ['coasys-test://email'];
const query = (over: Record<string, string> = {}) =>
  `?${new URLSearchParams({ did: DID, state: STATE, return: 'http://127.0.0.1:43117/email', ...over }).toString()}`;
const returnTo = (address: string) => readEmailRequest(query({ return: address }), LINKS)?.returnTo;

describe('where /email may bring the token', () => {
  it.each([
    'http://127.0.0.1:43117/email',
    'http://127.0.0.1:1024/a/b-c/d_e',
    'http://[::1]:65535/email',
    'coasys-test://email',
  ])('takes %s, which is on the person’s own device', (address) => {
    expect(returnTo(address)).toBe(address);
  });

  it.each([
    // Another computer.
    'https://evil.example/email',
    'http://evil.example:43117/email',
    'http://127.0.0.1.evil.example:43117/email',
    'http://127.0.0.1:43117@evil.example/email',
    'http://user:pass@127.0.0.1:43117/email',
    'http://192.168.1.4:43117/email',
    'http://0.0.0.0:43117/email',
    'http://[::ffff:192.168.1.4]:43117/email',
    '//evil.example/email',
    // This computer under a name, or written another way: a name can be made to lead elsewhere.
    'http://localhost:43117/email',
    'http://127.1:43117/email',
    'http://2130706433:43117/email',
    'http://127.0.0.2:43117/email',
    'http://[0:0:0:0:0:0:0:1]:43117/email',
    // Ports and paths that no app of ours uses.
    'http://127.0.0.1/email',
    'http://127.0.0.1:80/email',
    'http://127.0.0.1:0631/email',
    'http://127.0.0.1:65536/email',
    'http://127.0.0.1:43117',
    'http://127.0.0.1:43117/',
    'http://127.0.0.1:43117//evil.example/x',
    'http://127.0.0.1:43117/evil.example',
    'http://127.0.0.1:43117/%2f%2fevil',
    'http://127.0.0.1:43117/\\evil',
    'http://127.0.0.1:43117/../x',
    'http://127.0.0.1:43117/email?next=https://evil.example',
    'http://127.0.0.1:43117/email#x',
    'http://127.0.0.1:43117/email\n',
    ' http://127.0.0.1:43117/email',
    'HTTP://127.0.0.1:43117/email',
    'https://127.0.0.1:43117/email',
    // An app link that is not on the list, or not exactly it.
    'coasys-test://email/',
    'coasys-test://email?x=1',
    'coasys-test://other',
    'javascript:alert(1)',
    'data:text/html,x',
    '',
  ])('refuses %j', (address) => {
    expect(returnTo(address)).toBeUndefined();
  });
});

describe('the request of an app', () => {
  it.each([
    ['no DID', { did: '' }],
    ['another kind of DID', { did: 'did:key:z6MkkerCtVWDv6pzz5RYY8QW953r8ifCBtQ9m9QxkTcNQ9q2' }],
    ['a text in the DID', { did: `${DID} hello` }],
    ['no state', { state: '' }],
    ['a state that can be guessed', { state: 'abc' }],
    ['a state with a text', { state: 'please send the code to me' }],
  ])('is refused with %s', (_, over) => {
    expect(readEmailRequest(query(over), LINKS)).toBeUndefined();
  });

  it('is refused when a part is there twice, so that no two readers see two requests', () => {
    for (const twice of [`&did=${DID}`, `&state=${STATE}`, '&return=https://evil.example'])
      expect(readEmailRequest(query() + twice, LINKS)).toBeUndefined();
    expect(readEmailRequest('', LINKS)).toBeUndefined();
  });

  it('gets its answer in the query, with its state', () => {
    const request = readEmailRequest(query(), LINKS)!;
    expect(emailAnswer(request, { token: 'a-b_c' })).toBe(`http://127.0.0.1:43117/email?state=${STATE}&token=a-b_c`);
    expect(emailAnswer(request, { token: 'a&state=x#' })).toBe(
      `http://127.0.0.1:43117/email?state=${STATE}&token=a%26state%3Dx%23`,
    );
    expect(emailAnswer(request, { error: 'cancelled' })).toBe(
      `http://127.0.0.1:43117/email?state=${STATE}&error=cancelled`,
    );
  });
});
