import JSZip from 'jszip';

/**
 * exceljs, luckyexcel and our defined-names reader match tag and attribute
 * names as literal text, not by XML namespace. Files from some generators (e.g.
 * the .NET Open XML SDK) are valid but spell them differently: `<x:row>` for
 * `<row>`, or `ns0:id` for `r:id`. Rewrite those to the spelling the parsers
 * expect.
 */

const SPREADSHEET_NS =
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELATIONSHIPS_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** First element tag, skipping the XML declaration and comments. */
const ROOT_TAG_RE = /<(?![?!])[^>]*>/;

function unprefixSpreadsheetTags(xml: string): string {
  const rootTag = xml.match(ROOT_TAG_RE)?.[0];
  const prefix = rootTag?.match(/^<([\w.-]+):/)?.[1];
  if (!rootTag || !prefix) return xml;

  const declaration = `xmlns:${prefix}="${SPREADSHEET_NS}"`;
  if (!rootTag.includes(declaration)) return xml;

  const hasDefaultNamespace = /\sxmlns=/.test(rootTag);
  return xml
    .replace(
      declaration,
      hasDefaultNamespace ? '' : `xmlns="${SPREADSHEET_NS}"`,
    )
    .split(`<${prefix}:`)
    .join('<')
    .split(`</${prefix}:`)
    .join('</');
}

function renameRelationshipPrefixes(xml: string): string {
  const declarationRe = new RegExp(
    `\\s+xmlns:([\\w.-]+)="${RELATIONSHIPS_NS}"`,
    'g',
  );
  const prefixes = new Set(
    Array.from(xml.matchAll(declarationRe), (match) => match[1]),
  );
  prefixes.delete('r');
  if (prefixes.size === 0) return xml;

  let result = xml.replace(declarationRe, (declaration, prefix) =>
    prefix === 'r' ? declaration : '',
  );
  const attributeRe = new RegExp(
    `(\\s)(?:${[...prefixes].join('|').replace(/\./g, '\\.')}):(?=[\\w.-]+=")`,
    'g',
  );
  result = result.replace(attributeRe, '$1r:');

  const rootTag = result.match(ROOT_TAG_RE)?.[0];
  if (!rootTag || rootTag.includes('xmlns:r=')) return result;
  return result.replace(
    rootTag,
    rootTag.replace(
      /^<[\w.:-]+/,
      (start) => `${start} xmlns:r="${RELATIONSHIPS_NS}"`,
    ),
  );
}

/**
 * Returns a rewritten copy of the package, or the buffer it was given when no
 * part needs rewriting. An unreadable package is returned as is, so the parsers
 * report it.
 */
export async function normalizeXlsxNamespaces(
  buffer: ArrayBuffer,
): Promise<ArrayBuffer> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return buffer;
  }

  let changed = false;
  for (const name of Object.keys(zip.files)) {
    if (!name.startsWith('xl/') || !name.endsWith('.xml')) continue;
    const xml = await zip.files[name].async('string');
    const next = renameRelationshipPrefixes(unprefixSpreadsheetTags(xml));
    if (next !== xml) {
      zip.file(name, next);
      changed = true;
    }
  }

  // The copy only lives until parsing ends, so it is not worth compressing.
  return changed
    ? zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })
    : buffer;
}
