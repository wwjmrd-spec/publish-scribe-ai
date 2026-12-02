type SourceMetadata = {
  title: string;
  abstract: string;
  keywords: string[];
  authors: { name: string; designation: string }[];
};

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Only remove positively identified front matter, never everything before a
 * guessed Introduction or everything after References. Unknown content stays. */
export function preserveManuscriptBlocks<T extends { kind: string }>(
  blocks: T[], meta: SourceMetadata, textOf: (block: T) => string,
): T[] {
  const fields = new Set([meta.title, ...meta.authors.flatMap(a => [a.name, a.designation])]
    .map(normalize).filter(Boolean));
  let abstractRemaining = normalize(meta.abstract);
  const keywords = normalize(meta.keywords.join(', ')).replace(/[;,]/g, '');
  let front = true;
  return blocks.filter((block, index) => {
    if (!front || index >= 40 || !['paragraph', 'heading'].includes(block.kind)) {
      front = false;
      return true;
    }
    const text = normalize(textOf(block));
    if (fields.has(text)) return false;
    if (/^(abstract|keywords?|key words?)\s*[:.\-–—]?$/.test(text)) return false;
    const abstractText = text.replace(/^abstract\s*[:.\-–—]\s*/, '');
    if (abstractText && abstractRemaining &&
        (abstractRemaining === abstractText || abstractRemaining.startsWith(abstractText + ' '))) {
      abstractRemaining = abstractRemaining.slice(abstractText.length).trim();
      return false;
    }
    const keywordText = text.replace(/^(keywords?|key words?)\s*[:.\-–—]\s*/, '').replace(/[;,]/g, '');
    if (keywords && keywordText === keywords) return false;
    // A real body paragraph, figure, table or heading terminates front matter.
    // Never resume deleting when a later section happens to say "Abstract".
    front = false;
    return true;
  });
}