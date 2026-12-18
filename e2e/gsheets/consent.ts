import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { connectChrome } from './connect';
import { TOKEN_FILE } from './session';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
];

const b64url = (b: Buffer) => b.toString('base64url');

export const challengeOf = (verifier: string) =>
  b64url(createHash('sha256').update(verifier).digest());

export function consentUrl(p: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: p.state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export function withRefreshToken(file: string, refreshToken: string): void {
  const cur = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  writeFileSync(
    file,
    JSON.stringify({ ...cur, refresh_token: refreshToken }, null, 2),
    { mode: 0o600 },
  );
}

async function main() {
  const cur = JSON.parse(readFileSync(TOKEN_FILE, 'utf8')) as {
    client_id: string;
    client_secret: string;
  };
  const verifier = b64url(randomBytes(48));
  const state = b64url(randomBytes(16));
  let finish!: (code: string) => void;
  let fail!: (e: Error) => void;
  const done = new Promise<string>((res, rej) => {
    finish = res;
    fail = rej;
  });
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    const code = u.searchParams.get('code');
    const err = u.searchParams.get('error');
    res.setHeader('content-type', 'text/plain');
    if (u.searchParams.get('state') !== state || (!code && !err)) {
      res.statusCode = 400;
      res.end('Unexpected request.');
      return;
    }
    res.end(
      err ? 'Consent was refused. Close this tab.' : 'Done. Close this tab.',
    );
    if (err) fail(new Error(`Consent refused: ${err}`));
    else finish(code as string);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { browser, context } = await connectChrome();
  const page = await context.newPage();
  await page.goto(
    consentUrl({
      clientId: cur.client_id,
      redirectUri,
      challenge: challengeOf(verifier),
      state,
    }),
  );
  console.log('Consent page open in Chrome for Testing. Click Allow there.');
  const timeout = setTimeout(
    () => fail(new Error('No consent within 5 minutes.')),
    5 * 60_000,
  );
  try {
    const code = await done;
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: cur.client_id,
        client_secret: cur.client_secret,
        code_verifier: verifier,
      }).toString(),
    });
    const body = (await res.json()) as { refresh_token?: string };
    if (!res.ok || !body.refresh_token)
      throw new Error(
        `Token exchange failed (status ${res.status}${body.refresh_token ? '' : ', no refresh token'}).`,
      );
    withRefreshToken(TOKEN_FILE, body.refresh_token);
    console.log('Saved the refresh token to e2e/.gsheets/token.json.');
  } finally {
    clearTimeout(timeout);
    server.close();
    await page.close().catch(() => undefined);
    await browser.close();
  }
}

if (require.main === module)
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
