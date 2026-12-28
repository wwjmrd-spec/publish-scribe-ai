type SourceMetadata = {
  title: string;
  abstract: string;
  keywords: string[];
  authors: { name: string; designation: string }[];
  /** Other known wordings of the abstract (e.g. the one saved at submission). */
  extraAbstracts?: string[];
};

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Words only: no punctuation, superscript markers, e-mail addresses or ORCID ids. */
const tokens = (text: string) => normalize(text)
  .replace(/\S+@\S+/g, ' ')
  .replace(/\b\d{4}-\d{4}-\d{4}-\d{3}[\dx]\b/g, ' ')
  .split(/[^\p{L}]+/u)
  .filter(Boolean);

const TITLES = new Set(['prof', 'professor', 'dr', 'mr', 'mrs', 'ms', 'miss', 'phd', 'md', 'msc', 'assoc', 'asst',
  'associate', 'assistant', 'and', 'corresponding', 'author', 'authors', 'email', 'e', 'mail', 'orcid']);
const LABEL = /^(abstract|summary|keywords?|key words?|index terms)\s*[:.\-–—]?$/;
const KEYWORDS_LABEL = /^(keywords?|key words?|index terms)\s*[:.\-–—]\s*/;

/** Only remove positively identified front matter (title, author/affiliation
 * lines, abstract, keywords) that the first page already prints. Body content
 * is never cut by a guessed heading range; unknown content stays. */
export function preserveManuscriptBlocks<T extends { kind: string }>(
  blocks: T[], meta: SourceMetadata, textOf: (block: T) => string,
): T[] {
  const key = (text: string) => tokens(text).join(' ');
  const fields = new Set([meta.title, ...meta.authors.flatMap(a => [a.name, a.designation])]
    .map(normalize).filter(Boolean));
  const fieldKeys = new Set([...fields].map(key).filter(Boolean));
  const nameTokens = new Set(meta.authors.flatMap(a => tokens(a.name)).filter(t => t.length > 1 && !TITLES.has(t)));
  const affilTokens = new Set(meta.authors.flatMap(a => tokens(a.designation)));
  const abstracts = [meta.abstract, ...(meta.extraAbstracts || [])].map(a => new Set(tokens(a))).filter(s => s.size);
  let abstractRemaining = normalize(meta.abstract);
  const keywords = normalize(meta.keywords.join(', ')).replace(/[;,]/g, '');

  // A line made only of author names, titles (Prof., Dr.) and affiliations,
  // however the manuscript joins them, e.g. "Prof. Dr. Kim, Nguyen Van, University of X, Vietnam".
  const isAuthorLine = (toks: string[]) => {
    if (!toks.length || toks.length > 80) return false;
    const names = new Set(toks.filter(t => nameTokens.has(t)));
    const known = toks.filter(t => nameTokens.has(t) || affilTokens.has(t) || TITLES.has(t)).length;
    if (known === toks.length) return names.size > 0 || toks.length >= 3;
    return names.size >= 2 && toks.length <= 60 && known / toks.length >= 0.8;
  };
  const isAbstractText = (toks: string[]) => toks.length >= 12 && abstracts.some(set =>
    toks.filter(t => set.has(t)).length / toks.length >= 0.9);

  const keywordSet = new Set(tokens(meta.keywords.join(' ')));
  const isKeywordText = (toks: string[]) => toks.length > 0 && toks.length <= 80 &&
    toks.filter(t => keywordSet.has(t)).length / toks.length >= 0.8;
  // Contact lines sit between the authors and the abstract; they stay in the
  // article but do not end the front matter.
  const isContactLine = (text: string, toks: string[]) => toks.length <= 30 &&
    (/\S+@\S+\.\S+/.test(text) || /^\W*corresponding author/.test(text));

  const AFFILIATION = /\b(department|dept|faculty|universit\w*|institut\w*|college|school|laborator\w*|centre|center|hospital|academy|polytechnic|orcid)\b|\b\d{4}-\d{4}-\d{4}-\d{3}[\dx]\b/;
  const matchable = (block: T) => ['paragraph', 'heading'].includes(block.kind);
  // Position of the manuscript's own copy of the abstract. Once it is proven,
  // the short lines above it are the manuscript's title block (names,
  // departments, ORCID, e-mail) even when worded differently from the saved details.
  const abstractAt = blocks.slice(0, 40).findIndex(block => {
    if (!matchable(block)) return false;
    const text = normalize(textOf(block)).replace(/^abstract\s*[:.\-–—]\s*/, '');
    const whole = normalize(meta.abstract);
    return !!text && (text === whole || (text.length > 40 && whole.startsWith(text + ' ')) || isAbstractText(tokens(text)));
  });

  let front = true;
  let abstractDone = false;
  let keywordsDone = false;
  return blocks.filter((block, index) => {
    if (index < abstractAt) {
      if (!matchable(block)) return true;
      const text = normalize(textOf(block));
      const toks = tokens(text);
      if (!text || fields.has(text) || fieldKeys.has(toks.join(' ')) || LABEL.test(text)) return !text;
      if (isAuthorLine(toks)) return false;
      if (isContactLine(text, toks)) return true;
      return !(toks.length <= 45 && AFFILIATION.test(text));
    }
    if (!front || index >= 40 || !matchable(block)) {
      front = false;
      return true;
    }
    const text = normalize(textOf(block));
    if (!text) return true;
    const toks = tokens(text);
    if (fields.has(text) || (toks.length && fieldKeys.has(toks.join(' ')))) return false;
    if (LABEL.test(text)) return false;
    if (!keywordsDone) {
      const keywordText = text.replace(KEYWORDS_LABEL, '');
      if ((keywords && keywordText.replace(/[;,]/g, '') === keywords) || isKeywordText(tokens(keywordText))) {
        keywordsDone = true;
        return false;
      }
      // The abstract is removed only when the first page already prints all of it.
      const abstractText = text.replace(/^abstract\s*[:.\-–—]\s*/, '');
      if (abstractText && abstractRemaining &&
          (abstractRemaining === abstractText || abstractRemaining.startsWith(abstractText + ' '))) {
        abstractRemaining = abstractRemaining.slice(abstractText.length).trim();
        abstractDone = true;
        return false;
      }
      if (isAbstractText(tokens(abstractText))) {
        abstractDone = true;
        return false;
      }
    }
    if (!abstractDone && !keywordsDone && isAuthorLine(toks)) return false;
    if (!abstractDone && !keywordsDone && isContactLine(text, toks)) return true;
    // Unknown content always stays and ends the front matter; never resume
    // deleting when a later section happens to say "Abstract".
    front = false;
    return true;
  });
}
