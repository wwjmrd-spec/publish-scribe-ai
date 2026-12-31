/** Format caption labels without flattening scientific/italic inline markup. */
export function normalizeArticleCaptions(root: ParentNode): void {
  const doc = (root as Node).ownerDocument || document;
  const nextNumber = { table: 1, figure: 1 };
  root.querySelectorAll('p, figcaption, caption, h1, h2, h3, h4, h5, h6').forEach(node => {
    if (node.closest('td, th')) return;
    const el = node as HTMLElement;
    const text = el.textContent || '';
    // A colon/period after the number distinguishes a caption from prose such
    // as "Table 1 shows ...". Unnumbered labels need an adjacent table/figure.
    let match = text.match(/^\s*(Table|Fig|Figure)\.?\s*(\d+)\s*[:.]\s*/i);
    const adjacent = el.previousElementSibling?.matches('table, figure, img') || el.nextElementSibling?.matches('table, figure, img') || el.closest('figure');
    if (!match && adjacent) match = text.match(/^\s*(Table|Fig|Figure)\.?\s*()[:]\s*/i);
    if (!match) return;
    const kind = /^table$/i.test(match[1]) ? 'table' : 'figure';
    const number = match[2] ? Number(match[2]) : nextNumber[kind];
    nextNumber[kind] = number + 1;
    const label = kind === 'table' ? 'Table' : /^fig$/i.test(match[1]) ? 'Fig' : 'Figure';

    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let remaining = match[0].length;
    let boundary: Node | null = null;
    while ((boundary = walker.nextNode())) {
      if (remaining <= (boundary.textContent || '').length) break;
      remaining -= (boundary.textContent || '').length;
    }
    if (!boundary) return;
    const range = doc.createRange();
    range.selectNodeContents(el);
    range.setStart(boundary, remaining);
    const body = range.cloneContents();
    // Remove bold only, retaining em/i, sub/sup, links and equation spans.
    body.querySelectorAll('b, strong').forEach(b => b.replaceWith(...Array.from(b.childNodes)));
    body.querySelectorAll('*').forEach(n => (n as HTMLElement).style?.setProperty('font-weight', 'normal', 'important'));
    const prefix = doc.createElement('strong');
    prefix.textContent = `${label}. ${number}:`;
    prefix.style.setProperty('font-weight', 'bold', 'important');
    prefix.style.setProperty('font-style', 'normal', 'important');
    el.replaceChildren(prefix, doc.createTextNode(' '), body);
    el.style.setProperty('font-weight', 'normal', 'important');
    // Override the old ww-caption rule which italicised every caption; explicit
    // manuscript italics on the paragraph or its inline children are retained.
    el.style.setProperty('font-style', el.style.fontStyle || 'normal', 'important');
  });
}