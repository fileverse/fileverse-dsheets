// SheetJS neither writes nor reads the hidden state of an ODS sheet, which is
// `table:display="false"` on the table's style. Plain string matching: import
// also runs with no DOM.
import JSZip from 'jszip';

const HIDDEN_STYLE = 'taHidden';
/** The table style SheetJS writes, with the one property that differs. */
const HIDDEN_STYLE_XML =
  `<style:style style:name="${HIDDEN_STYLE}" style:family="table" style:master-page-name="mp1">` +
  '<style:table-properties table:display="false" style:writing-mode="lr-tb"/>' +
  '</style:style>';

const ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
};

export const decodeXml = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, body: string) => {
    if (body[0] !== '#') return ENTITIES[body] ?? entity;
    const hex = body[1] === 'x' || body[1] === 'X';
    return String.fromCodePoint(
      parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10),
    );
  });

const attribute = (tag: string, name: string): string | undefined => {
  const match = tag.match(new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`));
  return match?.[1] ?? match?.[2];
};

/** Marks as hidden the tables at the flagged positions of an ODS file. */
export async function hideOdsSheets(
  bytes: Uint8Array,
  hidden: boolean[],
): Promise<Uint8Array> {
  if (!hidden.some(Boolean)) return bytes;
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('content.xml')!.async('string');
  let table = 0;
  const patched = xml
    .replace(
      '</office:automatic-styles>',
      `${HIDDEN_STYLE_XML}</office:automatic-styles>`,
    )
    .replace(/<table:table\s[^>]*>/g, (tag) =>
      hidden[table++]
        ? tag.replace(
            /table:style-name="[^"]*"/,
            `table:style-name="${HIDDEN_STYLE}"`,
          )
        : tag,
    );
  zip.file('content.xml', patched);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Names of the hidden sheets of an ODS file; empty when it cannot be read. */
export async function readOdsHiddenSheetNames(
  buffer: ArrayBuffer,
): Promise<Set<string>> {
  const names = new Set<string>();
  try {
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file('content.xml')!.async('string');
    const hiddenStyles = new Set<string>();
    // `[^>]*[^/>]>` leaves out self-closing styles, which hold no properties.
    for (const [, open, body] of xml.matchAll(
      /(<style:style\s[^>]*[^/>]>)([\s\S]*?)<\/style:style>/g,
    )) {
      const name = attribute(open, 'style:name');
      if (
        name !== undefined &&
        attribute(open, 'style:family') === 'table' &&
        /table:display=["']false["']/.test(body)
      )
        hiddenStyles.add(name);
    }
    for (const [tag] of xml.matchAll(/<table:table\s[^>]*>/g)) {
      const style = attribute(tag, 'table:style-name');
      const name = attribute(tag, 'table:name');
      if (name !== undefined && style !== undefined && hiddenStyles.has(style))
        names.add(decodeXml(name));
    }
  } catch (error) {
    console.warn('[ods-import] could not read hidden sheets', error);
  }
  return names;
}
