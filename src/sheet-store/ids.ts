const ALPHABET =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// 248 = 4 * 62: bytes at or above it are dropped so every character is equally likely.
const randomBase62 = (length: number): string => {
  let out = '';
  const bytes = new Uint8Array(length * 2);
  while (out.length < length) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && out.length < length; i += 1) {
      if (bytes[i] < 248) out += ALPHABET[bytes[i] % 62];
    }
  }
  return out;
};

export const newRowId = (): string => randomBase62(10);
export const newColId = (): string => randomBase62(6);
/** New tab ID: `t` plus 12 hex characters (48 random bits). Tab IDs are repeated in every top-level Yjs name of the tab, so a uuid costs about 24 more bytes per stored cell. */
export const newTabId = (): string => {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `t${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
};

/** Longest tab ID the store treats as short; the engine's uuids (36 characters) are not. */
export const SHORT_TAB_ID_LENGTH = 16;

export const newEntryId = (): string => randomBase62(10);

/** Row or column ID of a migrated sheet: `m_` plus the v1 index. `_` is not base62, so no random ID has this form. */
export const migratedAxisId = (index: number): string => `m_${index}`;

/** The v1 index of a migrated row or column ID, or -1 for any other ID. */
export const migratedAxisIndex = (id: string): number =>
  /^m_\d+$/.test(id) ? Number(id.slice(2)) : -1;

/** Tab IDs name top-level types and map keys, so `/` and `:` are not allowed. */
export const isValidTabId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && !/[:/]/.test(id);

/** Row, column and entry IDs are joined with `:` in keys. */
export const isValidAxisId = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && !id.includes(':');
