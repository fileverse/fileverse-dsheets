import { test, expect } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SCOPES, challengeOf, consentUrl, withRefreshToken } from './consent';

test('the consent URL asks for the two scopes, offline access and PKCE', () => {
  const u = new URL(
    consentUrl({
      clientId: 'cid',
      redirectUri: 'http://127.0.0.1:5555',
      challenge: 'chal',
      state: 'st',
    }),
  );
  expect(u.origin + u.pathname).toBe(
    'https://accounts.google.com/o/oauth2/v2/auth',
  );
  expect(u.searchParams.get('scope')).toBe(SCOPES.join(' '));
  expect(SCOPES).toEqual([
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/drive.file',
  ]);
  expect(u.searchParams.get('access_type')).toBe('offline');
  expect(u.searchParams.get('prompt')).toBe('consent');
  expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  expect(u.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5555');
});

test('the PKCE challenge is the S256 of the verifier (RFC 7636 example)', () => {
  expect(challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('saving the refresh token keeps the other fields', () => {
  const file = path.join(
    mkdtempSync(path.join(tmpdir(), 'gs-consent-')),
    't.json',
  );
  writeFileSync(file, JSON.stringify({ client_id: 'a', client_secret: 'b' }));
  withRefreshToken(file, 'r');
  expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
    client_id: 'a',
    client_secret: 'b',
    refresh_token: 'r',
  });
});
