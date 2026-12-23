/** The address of a host a person types: one normalised form, and why one is not taken. */
import { describe, expect, it } from 'vitest';

import { addressHost, addressProblemWords, parseHostAddress } from '../src/shared/connect/hostAddress';

describe('parseHostAddress', () => {
  it('takes a bare name as https and drops the executor path', () => {
    expect(parseHostAddress('host.example')).toEqual({ address: 'https://host.example' });
    expect(parseHostAddress('wss://host.example:1/graphql')).toEqual({ address: 'https://host.example:1' });
    expect(parseHostAddress('https://host.example/team/')).toEqual({ address: 'https://host.example/team' });
  });
  it('refuses plain http off this computer, and takes it on this computer', () => {
    expect(parseHostAddress('http://host.example')).toEqual({ problem: 'no-tls' });
    expect(parseHostAddress('ws://host.example')).toEqual({ problem: 'no-tls' });
    expect(parseHostAddress('http://127.0.0.1:12700')).toEqual({ address: 'http://127.0.0.1:12700' });
    expect(parseHostAddress('localhost:12700')).toEqual({ address: 'http://localhost:12700' });
  });
  it('refuses empty, credentials and other schemes', () => {
    expect(parseHostAddress('  ')).toEqual({ problem: 'empty' });
    expect(parseHostAddress('https://a:b@host.example')).toEqual({ problem: 'not-an-address' });
    expect(parseHostAddress('ftp://host.example')).toEqual({ problem: 'not-an-address' });
  });
  it('refuses a host name longer than DNS allows (253 characters)', () => {
    const label = 'a'.repeat(60);
    const long = `cloud.hosting.coasys.app.${[label, label, label, label].join('.')}.attacker.example`;
    expect(parseHostAddress(`https://${long}`)).toEqual({ problem: 'not-an-address' });
    const longest = [label, label, label, 'b'.repeat(62)].join('.') + '.example';
    expect(longest.length).toBe(253);
    expect(parseHostAddress(`https://${longest}`)).toEqual({ address: `https://${longest}` });
  });
});

describe('addressHost and addressProblemWords', () => {
  it('names a host by its host and path', () => {
    expect(addressHost('https://host.example/team/')).toBe('host.example/team');
    expect(addressHost('not a url')).toBe('not a url');
  });
  it('says each problem in words', () => {
    expect(addressProblemWords('empty')).toBe('Enter a host address.');
    expect(addressProblemWords('no-tls')).toBe('Use an address that starts with https://.');
  });
});
