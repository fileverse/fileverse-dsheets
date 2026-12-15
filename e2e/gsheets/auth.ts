import { readFileSync } from 'node:fs';
import { TOKEN_FILE } from './session';

const MARK = '[redacted]';

const PATTERNS: RegExp[] = [
  /ya29\.[\w-]+/g,
  /1\/\/[\w-]{20,}/g,
  /GOCSPX-[\w-]+/g,
  /[\w-]+\.apps\.googleusercontent\.com/g,
  /[A-Za-z0-9_-]{40,}/g,
];

// Secrets read from the token file in this process; redact() removes them
// exactly, whatever they look like.
const known = new Set<string>();

export function redact(text: string): string {
  let out = text;
  for (const s of [...known].sort((a, b) => b.length - a.length))
    out = out.split(s).join(MARK);
  for (const p of PATTERNS) out = out.replace(p, MARK);
  return out;
}

type TokenFile = {
  client_id: string;
  client_secret: string;
  refresh_token: string;
};

function readTokenFile(file: string): TokenFile {
  let parsed: Partial<TokenFile>;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<TokenFile>;
  } catch {
    throw new Error(
      `Cannot read the Google token file: ${file}. See spec section 5.1.`,
    );
  }
  const { client_id, client_secret, refresh_token } = parsed;
  if (!client_id || !client_secret || !refresh_token)
    throw new Error(
      `Token file ${file} needs client_id, client_secret and refresh_token.`,
    );
  for (const s of [client_id, client_secret, refresh_token]) known.add(s);
  return { client_id, client_secret, refresh_token };
}

export async function accessToken(
  fetchFn: typeof fetch = fetch,
  file: string = TOKEN_FILE,
): Promise<string> {
  const t = readTokenFile(file);
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: t.client_id,
      client_secret: t.client_secret,
      refresh_token: t.refresh_token,
    }).toString(),
  });
  const text = await res.text();
  if (!res.ok)
    throw new Error(
      `Google token exchange failed with status ${res.status}: ${redact(text).slice(0, 200)}`,
    );
  let token: unknown;
  try {
    token = (JSON.parse(text) as { access_token?: unknown }).access_token;
  } catch {
    token = undefined;
  }
  if (typeof token !== 'string' || !token)
    throw new Error('Google token exchange returned no access token.');
  known.add(token);
  return token;
}
