export function isNumericOnly(value: string | number) {
  return Number.isFinite(Number(value)) && !Number.isNaN(Number(value));
}

export function isHexValue(str: string): boolean {
  // Accepts with or without 0x prefix, but digits only (007, 05) are a number,
  // not a hex address, as in Google Sheets.
  return /^0x?[a-fA-F0-9]+$/.test(str) && !/^\d+$/.test(str);
}
