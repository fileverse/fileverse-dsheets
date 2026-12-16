// What two products must agree on in a copied payload: the plain text exactly,
// and only the shape of the HTML table, since their styling never matches.

export function tableShape(html: string): string {
  const rows = html.match(/<tr[\s>][\s\S]*?<\/tr>/gi);
  if (!rows) return 'no table';
  const span = (tag: string, name: string) =>
    Number(new RegExp(`${name}=["']?(\\d+)`, 'i').exec(tag)?.[1] ?? 1);
  return rows
    .map((row) => {
      const cells = (row.match(/<t[dh][\s/>][^>]*>|<t[dh]>/gi) ?? []).map(
        (tag) => {
          const c = span(tag, 'colspan');
          const r = span(tag, 'rowspan');
          const marks = `${c > 1 ? `c${c}` : ''}${r > 1 ? `r${r}` : ''}`;
          return marks || '1';
        },
      );
      return `[${cells.join(',')}]`;
    })
    .join('');
}

export const clipboardKeys = (
  range: string,
  clip: { text: string; html: string },
): Record<string, string> => ({
  [`clipboard ${range} text`]: clip.text,
  [`clipboard ${range} html`]: tableShape(clip.html),
});
