export const inviteSheet = (invite: string) =>
  new URL(invite).searchParams.get('sheet');

export function joinUrl(
  invite: string,
  base: string,
  opts: { store?: boolean; selfCheckMs?: number } = {},
) {
  const url = new URL(invite);
  if (opts.store === true) url.searchParams.set('store', '1');
  if (opts.store === false) url.searchParams.delete('store');
  if (opts.selfCheckMs)
    url.searchParams.set('selfCheckMs', String(opts.selfCheckMs));
  return `${base}/?${url.searchParams.toString()}${url.hash}`;
}
