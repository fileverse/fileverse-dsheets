export const getHash = () =>
  typeof window !== 'undefined'
    ? decodeURIComponent(window.location.hash.replace('#', ''))
    : undefined;

export const getKeyFromURLParams = (searchParams: URLSearchParams) => {
  const urlHash = getHash();
  if (!urlHash) return searchParams.get('key');
  const params = new URLSearchParams(urlHash);
  return params.get('key');
};

export const getInviteURL = ({
  roomId,
  roomKey,
  sheetId,
  storeMode,
}: {
  roomId: string;
  roomKey: string;
  sheetId: string;
  storeMode: boolean;
}) =>
  `${window.location.origin}${window.location.pathname}?${storeMode ? 'store=1&' : ''}collaborationId=${roomId}&sheet=${sheetId}#key=${roomKey}`;

export function getSheetIdFromURL(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get('sheet');
}

export function setURLParams(params: Record<string, string | null>): void {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(params)) {
    if (value === null) {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, value);
    }
  }
  window.history.replaceState({}, '', url.toString());
}
