export type Quiet = { key: string; since: number };

export const nextQuiet = (
  prev: Quiet | null,
  key: string,
  now: number,
): Quiet => (prev && prev.key === key ? prev : { key, since: now });

export const isQuiet = (q: Quiet, now: number, quietMs: number) =>
  now - q.since >= quietMs;
