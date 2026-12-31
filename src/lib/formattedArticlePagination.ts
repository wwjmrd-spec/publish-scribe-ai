import { convertMetafileImages } from './metafileImages';
import { normalizeArticleCaptions } from './articleCaptions';
import { preserveManuscriptBlocks } from '../../supabase/functions/_shared/manuscriptContent';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const PAGE_PADDING_MM = 15;
const CONTENT_WIDTH_MM = A4_WIDTH_MM - PAGE_PADDING_MM * 2;
const CONTENT_HEIGHT_MM = A4_HEIGHT_MM - PAGE_PADDING_MM * 2;
const BODY_HEADER_MM = 8;
const BODY_FOOTER_MM = 8;
const BODY_CONTENT_HEIGHT_MM = CONTENT_HEIGHT_MM - BODY_HEADER_MM - BODY_FOOTER_MM;
const MM_TO_PX = 96 / 25.4;

/** Marker attribute used to map PDF pages back onto the editor's elements. */
export const PAGE_MARK_ATTR = 'data-ww-pidx';

const waitForImages = async (root: ParentNode) => {
  const images = Array.from(root.querySelectorAll('img')) as HTMLImageElement[];
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          const timeout = window.setTimeout(() => resolve(), 2500);
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
          img.addEventListener('load', () => window.clearTimeout(timeout), { once: true });
          img.addEventListener('error', () => window.clearTimeout(timeout), { once: true });
        }),
    ),
  );
};

const absolutizeImages = (root: ParentNode) => {
  const origin = window.location.origin;
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (src.startsWith('/')) img.setAttribute('src', origin + src);
    if (!src.startsWith('data:')) (img as HTMLImageElement).crossOrigin = 'anonymous';
  });
};

const pageCss = `
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #525659; font-family: Georgia, 'Times New Roman', serif; }
    .formatted-a4-document { background: #525659; padding: 20px 0; }
    .formatted-a4-page { width: ${A4_WIDTH_MM}mm; min-height: ${A4_HEIGHT_MM}mm; height: ${A4_HEIGHT_MM}mm; margin: 0 auto 18px; padding: ${PAGE_PADDING_MM}mm; background: #fff; color: #0f172a; box-shadow: 0 5px 18px rgba(0,0,0,.32); overflow: hidden; page-break-after: always; break-after: page; position: relative; display: flex; flex-direction: column; }
    .formatted-a4-page:last-child { page-break-after: auto; break-after: auto; }
    .formatted-page-content { width: ${CONTENT_WIDTH_MM}mm; flex: 1; min-height: 0; }
    .formatted-cover-page { padding-bottom: ${PAGE_PADDING_MM}mm; }
    .formatted-cover-page .formatted-page-content { overflow: hidden; }
    /* Cover page: upper block flexes/auto-scales, bottom block (dates + how-to-cite + www bar) is pinned. */
    .formatted-cover-main { flex: 1 1 auto; min-height: 0; overflow: hidden; }
    .formatted-cover-scale { transform-origin: top left; }
    .formatted-cover-bottom { flex: 0 0 auto; width: ${CONTENT_WIDTH_MM}mm; margin-top: 3mm; }
    /* Body text continued in the blank space under the abstract box on page 1. */
    .formatted-body-content.formatted-cover-flow { width: auto; height: auto; margin: 0; padding-top: 0; overflow: visible; }
    .formatted-cover-page .formatted-page-footer { flex: 0 0 auto; margin: 0; padding-top: 1mm; background: #fff; }

    .formatted-body-page { display: flex; flex-direction: column; }
    .formatted-running-head { height: ${BODY_HEADER_MM}mm; border-bottom: 1px solid #cbd5e1; color: #475569; font-family: Arial, sans-serif; font-size: 9px; line-height: 5mm; }
    .formatted-body-content { width: ${CONTENT_WIDTH_MM}mm; height: ${BODY_CONTENT_HEIGHT_MM}mm; margin: 0 auto; padding-top: 4mm; overflow: hidden; font-size: 10.8px; line-height: 1.62; color: #1f2937; }
    .formatted-body-content h1, .formatted-body-content h2, .formatted-body-content h3 { font-family: Georgia, 'Times New Roman', serif; color: #0f172a; font-weight: 700; line-height: 1.25; margin: 12px 0 5px; }
    .formatted-body-content h1 { font-size: 14px; } .formatted-body-content h2 { font-size: 12.5px; } .formatted-body-content h3 { font-size: 11.5px; }
    .formatted-body-content p { text-align: justify; margin: 4px 0; }
    .formatted-body-content ul, .formatted-body-content ol { margin: 5px 0 6px 18px; padding: 0; }
    .formatted-body-content li { margin: 2px 0; text-align: justify; }
    .formatted-body-content figure, .formatted-body-content table, .ww-figure, .ww-data-table { break-inside: avoid; page-break-inside: avoid; }
    .formatted-body-content img { max-width: 100%; max-height: 210mm; height: auto; object-fit: contain; }
    .formatted-body-content table { border-collapse: collapse; width: 100%; margin: 9px 0 12px; table-layout: fixed; word-wrap: break-word; }
    .formatted-body-content th, .formatted-body-content td { border: 1px solid #94a3b8; padding: 5px 6px; font-size: 9.2px; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; text-align: left; }
    .formatted-body-content th { background: #e2e8f0; font-weight: 700; text-align: left; }
    .formatted-body-content table { border: 1px solid #94a3b8; margin-left: 0; margin-right: auto; empty-cells: show; }
    .formatted-body-content .ww-references-materialized { font-size: 9.5px; line-height: 1.4; margin: 2px 0 6px; }
    .formatted-body-content .ww-reference-item { display: block; margin: 1px 0; padding-left: 18px; text-indent: -18px; text-align: justify; font-size: 9.5px; line-height: 1.4; }
    .formatted-body-content .ww-reference-number { display: inline-block; min-width: 16px; font-weight: 700; text-indent: 0; }
    .formatted-body-content .ww-reference-text { text-indent: 0; }
    .formatted-body-content sub, .formatted-body-content sup { font-size: .72em; line-height: 0; position: relative; vertical-align: baseline; }
    .formatted-body-content sup { top: -.48em; } .formatted-body-content sub { bottom: -.22em; }
    .formatted-body-content .ww-equation { display: inline-block; max-width: 100%; font-family: 'Cambria Math', 'STIX Two Math', 'Times New Roman', serif; white-space: nowrap; vertical-align: middle; break-inside: avoid; page-break-inside: avoid; }
    .formatted-body-content .ww-frac { display:inline-flex; flex-direction:column; text-align:center; vertical-align:middle; line-height:1.05; margin:0 2px; }
    .formatted-body-content .ww-frac-num { border-bottom:1px solid currentColor; padding:0 2px 1px; }
    .formatted-body-content .ww-frac-den { padding:1px 2px 0; }
    .formatted-page-footer { height: ${BODY_FOOTER_MM}mm; border-top: 1px solid #cbd5e1; color: #64748b; font-family: Arial, sans-serif; font-size: 9px; line-height: ${BODY_FOOTER_MM}mm; text-align: center; }
    @media print { body, .formatted-a4-document { background: #fff; padding: 0; } .formatted-a4-page { margin: 0; box-shadow: none; } }
    @media (max-width: 900px) {
      .formatted-a4-document { padding: 6px 0; }
      .formatted-a4-page { transform: scale(0.46); transform-origin: top center; margin: 0 auto -160mm; }
    }
    @media (max-width: 640px) { .formatted-a4-page { transform: scale(0.42); margin-bottom: -170mm; } }
    @media (max-width: 420px) { .formatted-a4-page { transform: scale(0.34); margin-bottom: -195mm; } }
  </style>`;

const esc = (value = '') =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const norm = (value = '') => value.toLowerCase().replace(/^\s*\d+[.)]?\s*/, '').replace(/[^a-z0-9]/g, '').trim();

function topLevelHtml(root: ParentNode): string[] {
  const nodes = Array.from(root.childNodes).filter((node) => node.nodeType === Node.ELEMENT_NODE || (node.textContent || '').trim());
  return nodes.map((node) => (node as HTMLElement).outerHTML || node.textContent || '');
}

function createBodyPage(content: string, pageNumber: number, totalPlaceholder = '...') {
  return `<section class="formatted-a4-page formatted-body-page" data-formatted-page="body">
    <div class="formatted-running-head">World Wide Journal of Multidisciplinary Research and Development</div>
    <div class="formatted-body-content">${content}</div>
    <div class="formatted-page-footer">~ ${pageNumber} ~</div>
  </section>`;
}

export interface PaginationOptions {
  startPage?: number;            // starting page number (default 1)
  showFirstPageNumber?: boolean; // include footer/page-number on the cover page
}

function cloneContentRoot(source: ParentNode): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = topLevelHtml(source).join('');
  wrapper.querySelectorAll('style, script').forEach((node) => node.remove());
  return wrapper;
}

/** Heading tag, or a short paragraph whose text is entirely bold (manuscripts often style headings that way). */
export function isHeadingLikeElement(el: Element): boolean {
  if (/^h[1-6]$/i.test(el.tagName)) return true;
  if (el.tagName.toLowerCase() !== 'p') return false;
  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 90) return false;
  const bold = Array.from(el.querySelectorAll('strong, b')).map((n) => n.textContent || '').join('').replace(/\s+/g, '');
  return bold.length > 0 && bold === text.replace(/\s+/g, '');
}

/**
 * Remove title / author names / affiliations / abstract / keywords that the
 * manuscript body repeats — they belong only on the first page.
 */
export function removeDuplicateFrontMatter(root: HTMLElement, firstPage: HTMLElement | null) {
  if (!firstPage) return;
  const elements = Array.from(root.children).map(el => ({kind: /^(p|h[1-6])$/i.test(el.tagName) ? 'paragraph' : 'other', el}));
  const authorLine = firstPage.querySelector('.ww-authors');
  const affils = Array.from(firstPage.querySelectorAll('.ww-affil'));
  const meta = {
    title: firstPage.querySelector('h1')?.textContent || '',
    abstract: firstPage.querySelector('.ww-abstract')?.textContent || '',
    keywords: (firstPage.querySelector('.ww-keywords')?.textContent || '').split(/[,;]/).map(s=>s.trim()),
    authors: [{name: authorLine?.textContent || '',designation:''}, ...affils.map(el=>({name:'',designation:el.textContent || ''})),
      ...Array.from(firstPage.querySelectorAll('[data-front-matter]')).map(el=>({name:el.textContent || '',designation:''}))],
  };
  const kept = new Set(preserveManuscriptBlocks(elements, meta, block=>block.el.textContent || ''));
  elements.forEach(block=>{if(!kept.has(block))block.el.remove();});
}

/** Deduplicate only an identical reference heading/list pair. Never remove
 * intervening sections or references just because another heading follows. */
export function removeDuplicateReferenceSections(root: HTMLElement) {
  const seen = new Set<string>();
  for (const heading of Array.from(root.children)) {
    if (!['references','bibliography','workscited'].includes(norm(heading.textContent || ''))) continue;
    const list = heading.nextElementSibling;
    if (!list || !['OL','UL'].includes(list.tagName)) continue;
    const key = norm(heading.textContent || '') + list.innerHTML;
    if (seen.has(key)) { heading.remove(); list.remove(); }
    else seen.add(key);
  }
}

function materializeReferenceNumbers(root: HTMLElement) {
  root.querySelectorAll('ol').forEach((list) => {
    const previousHeading = list.previousElementSibling;
    const isReferenceList =
      list.classList.contains('ww-references') ||
      (!!previousHeading && /^h[1-6]$/i.test(previousHeading.tagName) && ['references', 'bibliography', 'workscited'].includes(norm(previousHeading.textContent || '')));
    if (!isReferenceList) return;

    // Emit each reference as a sibling <p> directly into the flow so the
    // paginator can split the references list across pages without leaving
    // blank space at the bottom of the previous page.
    const items: HTMLElement[] = [];
    Array.from(list.children).forEach((child, index) => {
      if (child.tagName.toLowerCase() !== 'li') return;
      const item = document.createElement('p');
      item.className = 'ww-reference-item';
      const mark = child.getAttribute(PAGE_MARK_ATTR);
      if (mark) item.setAttribute(PAGE_MARK_ATTR, mark);
      item.innerHTML = `<span class="ww-reference-number">${index + 1}.</span><span class="ww-reference-text">${(child as HTMLElement).innerHTML}</span>`;
      items.push(item);
    });

    const parent = list.parentNode;
    if (!parent) return;
    items.forEach((item) => parent.insertBefore(item, list));
    list.remove();
  });
}

function getBodyRoot(template: HTMLTemplateElement, firstPage: HTMLElement | null, flowRoot: HTMLElement | null) {
  if (flowRoot) {
    const root = cloneContentRoot(flowRoot);
    removeDuplicateFrontMatter(root, firstPage);
    removeDuplicateReferenceSections(root);
    materializeReferenceNumbers(root);
    return root;
  }

  const sourceRoot = template.content.querySelector('.wwjmrd-article, .formatted-a4-document') || template.content;
  const root = cloneContentRoot(sourceRoot);
  root.querySelectorAll('[data-a4-page="first"], .ww-first-page, [data-formatted-page="first"]').forEach((node) => node.remove());
  removeDuplicateFrontMatter(root, firstPage);
  removeDuplicateReferenceSections(root);
  materializeReferenceNumbers(root);
  return root;
}

/**
 * Split a paragraph/heading into TWO parts: as many words as fit in `firstMaxPx`
 * (current page's remaining height) and the remainder. Never produces single-word
 * fragments unless the element literally has one word.
 */
function splitParagraphFirstFit(
  el: HTMLElement,
  measure: HTMLElement,
  firstMaxPx: number,
): { first: string | null; rest: string | null } {
  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let walked: Node | null;
  while ((walked = walker.nextNode())) textNodes.push(walked as Text);
  const wordEnds: Array<{ node: Text; offset: number }> = [];
  textNodes.forEach((node) => {
    const value = node.data;
    const re = /\S+/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(value))) wordEnds.push({ node, offset: match.index + match[0].length });
  });
  if (wordEnds.length <= 1) return { first: null, rest: el.outerHTML };

  const fragmentHtml = (start: boolean, splitIndex: number) => {
    const boundary = wordEnds[splitIndex - 1];
    const range = document.createRange();
    if (start) {
      range.setStart(el, 0);
      range.setEnd(boundary.node, boundary.offset);
    } else {
      range.setStart(boundary.node, boundary.offset);
      range.setEnd(el, el.childNodes.length);
    }
    const clone = el.cloneNode(false) as HTMLElement;
    clone.appendChild(range.cloneContents());
    return clone;
  };

  let low = 1;
  let high = wordEnds.length;
  let best = 0;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const clone = fragmentHtml(true, mid);
    measure.innerHTML = clone.outerHTML;
    if (measure.scrollHeight <= firstMaxPx) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  // Avoid orphans: require ~one line of words on the current page, otherwise
  // push the whole paragraph to the next page.
  const MIN_WORDS_ON_PAGE = 6;
  if (best < MIN_WORDS_ON_PAGE) return { first: null, rest: el.outerHTML };
  if (best >= wordEnds.length) return { first: el.outerHTML, rest: null };

  const firstEl = fragmentHtml(true, best);
  const restEl = fragmentHtml(false, best);
  return { first: firstEl.outerHTML, rest: restEl.outerHTML };
}

// Split a paragraph that is bigger than a full page into N page-sized chunks.
function splitWordsIntoElements(el: HTMLElement, measure: HTMLElement, maxHeightPx: number) {
  const parts: string[] = [];
  let remainder: string | null = el.outerHTML;
  let guard = 0;
  while (remainder && guard++ < 50) {
    const tpl = document.createElement('template');
    tpl.innerHTML = remainder.trim();
    const current = tpl.content.firstElementChild as HTMLElement | null;
    if (!current) break;
    const { first, rest } = splitParagraphFirstFit(current, measure, maxHeightPx);
    if (first) {
      parts.push(first);
      if (!rest) break;
      remainder = rest;
    } else {
      // Even the minimum chunk doesn't fit — emit the whole remainder as one block.
      parts.push(remainder);
      break;
    }
  }
  return parts.length ? parts : [el.outerHTML];
}

export function splitListIntoElements(el: HTMLElement, measure: HTMLElement, maxHeightPx: number) {
  const items = Array.from(el.children).filter((child) => child.tagName.toLowerCase() === 'li') as HTMLElement[];
  if (items.length <= 1) return [el.outerHTML];

  const parts: string[] = [];
  let current: string[] = [];
  const ordered = el.tagName.toLowerCase() === 'ol';
  const step = el.hasAttribute('reversed') ? -1 : 1;
  let number = el.hasAttribute('start') ? Number(el.getAttribute('start')) : (step === -1 ? items.length : 1);
  const numbers = items.map(item => {
    if (item.hasAttribute('value')) number = Number(item.getAttribute('value'));
    const value = number;
    number += step;
    return value;
  });
  let offset = 0;
  const listShell = (html: string[]) => {
    const clone = el.cloneNode(false) as HTMLElement;
    if (ordered) clone.setAttribute('start', String(numbers[offset]));
    clone.innerHTML = html.join('');
    return clone;
  };

  for (const item of items) {
    const next = [...current, item.outerHTML];
    const clone = listShell(next);
    measure.innerHTML = clone.outerHTML;

    if (measure.scrollHeight > maxHeightPx && current.length) {
      const pageList = listShell(current);
      parts.push(pageList.outerHTML);
      offset += current.length;
      current = [item.outerHTML];
    } else {
      current = next;
    }
  }

  if (current.length) {
    const pageList = listShell(current);
    parts.push(pageList.outerHTML);
  }

  return parts;
}

interface TableParts {
  header: string;
  groups: string[];
  shell: (rowsHtml: string[]) => string;
}

/**
 * Break a table into header rows + "row groups". A group is one row, or a set
 * of rows tied together by a merged (rowspan) box — we never cut through one.
 */
function tableParts(el: HTMLElement): TableParts | null {
  const thead = el.querySelector(':scope > thead');
  const headRows = thead ? (Array.from(thead.querySelectorAll(':scope > tr')) as HTMLTableRowElement[]) : [];
  const bodyRows = Array.from(el.querySelectorAll(':scope > tbody > tr, :scope > tr')) as HTMLTableRowElement[];
  let header = headRows.map((r) => r.outerHTML).join('');
  let rows = bodyRows;
  if (!headRows.length && rows.length > 1) {
    const first = rows[0];
    const isHeader = Array.from(first.children).every((cell) => cell.tagName.toLowerCase() === 'th')
      && Array.from(first.children).every((cell) => ((cell as HTMLTableCellElement).rowSpan || 1) <= 1);
    if (isHeader) {
      header = first.outerHTML;
      rows = rows.slice(1);
    }
  }
  if (!rows.length) return null;

  const groups: string[] = [];
  let group: string[] = [];
  let reach = -1;
  rows.forEach((row, index) => {
    group.push(row.outerHTML);
    Array.from(row.children).forEach((cell) => {
      const span = Math.max(1, (cell as HTMLTableCellElement).rowSpan || 1);
      reach = Math.max(reach, index + span - 1);
    });
    if (reach <= index) {
      groups.push(group.join(''));
      group = [];
    }
  });
  if (group.length) groups.push(group.join(''));

  const colgroup = el.querySelector(':scope > colgroup')?.outerHTML || '';
  const shell = (rowsHtml: string[]) => {
    const table = el.cloneNode(false) as HTMLElement;
    table.innerHTML = `${colgroup}${header ? `<thead>${header}</thead>` : ''}<tbody>${rowsHtml.join('')}</tbody>`;
    return table.outerHTML;
  };
  return { header, groups, shell };
}

/**
 * Take as many leading row groups as fit in `maxHeightPx` and return the rest
 * as ONE table, so a table only breaks where a page actually ends.
 */
export function splitTableAtHeight(
  el: HTMLElement,
  measure: HTMLElement,
  maxHeightPx: number,
): { first: string | null; rest: string | null } {
  const parts = tableParts(el);
  if (!parts || parts.groups.length <= 1) return { first: null, rest: el.outerHTML };
  let count = 0;
  for (let i = 1; i <= parts.groups.length; i++) {
    measure.innerHTML = parts.shell(parts.groups.slice(0, i));
    if (measure.scrollHeight <= maxHeightPx) count = i;
    else break;
  }
  if (count === 0) return { first: null, rest: el.outerHTML };
  if (count >= parts.groups.length) return { first: el.outerHTML, rest: null };
  return { first: parts.shell(parts.groups.slice(0, count)), rest: parts.shell(parts.groups.slice(count)) };
}

function splitTableIntoElements(el: HTMLElement, measure: HTMLElement, maxHeightPx: number) {
  const pieces: string[] = [];
  let remainder: string | null = el.outerHTML;
  let guard = 0;
  while (remainder && guard++ < 200) {
    const tpl = document.createElement('template');
    tpl.innerHTML = remainder.trim();
    const current = tpl.content.firstElementChild as HTMLElement | null;
    if (!current) break;
    const { first, rest } = splitTableAtHeight(current, measure, maxHeightPx);
    if (!first) { pieces.push(remainder); break; }
    pieces.push(first);
    remainder = rest;
  }
  return pieces.length ? pieces : [el.outerHTML];
}

function splitOversizedBlock(block: string, measure: HTMLElement, maxHeightPx: number): string[] {
  const template = document.createElement('template');
  template.innerHTML = block.trim();
  const el = template.content.firstElementChild as HTMLElement | null;
  if (!el) return [block];

  const tag = el.tagName.toLowerCase();
  if (tag === 'table') return splitTableIntoElements(el, measure, maxHeightPx);
  if (tag === 'ul' || tag === 'ol') return splitListIntoElements(el, measure, maxHeightPx);
  if (tag === 'p' || /^h[1-6]$/.test(tag)) return splitWordsIntoElements(el, measure, maxHeightPx);
  if ((tag === 'div' || tag === 'section') && el.children.length > 1) return topLevelHtml(el);
  return [block];
}

const coverLeftCell = (cover: ParentNode) =>
  (cover.querySelector('.ww-abstract') || cover.querySelector('h1'))?.closest('td') as HTMLElement | null;

/** Splits the cover into its upper block and the pinned bottom block heights. */
function coverAvailableHeight(cover: HTMLElement, host: HTMLElement, showFirstPageNumber: boolean) {
  const box = document.createElement('div');
  box.style.cssText = `width:${CONTENT_WIDTH_MM}mm;`;
  host.appendChild(box);
  const clone = cover.cloneNode(true) as HTMLElement;
  const bottom = clone.querySelector('.ww-cover-bottom') as HTMLElement | null;
  let bottomPx = 0;
  if (bottom) {
    box.innerHTML = bottom.innerHTML;
    bottomPx = box.scrollHeight;
    bottom.remove();
  }
  box.innerHTML = clone.innerHTML;
  const availablePx = CONTENT_HEIGHT_MM * MM_TO_PX - bottomPx - (bottom ? 3 * MM_TO_PX : 0)
    - (showFirstPageNumber ? BODY_FOOTER_MM * MM_TO_PX : 0) - 4;
  return { box, availablePx, hasBottom: !!bottom };
}

/**
 * Moves as much leading body text as fits into the blank space below the
 * abstract/keywords box of page 1 out of `blocks` and returns its HTML.
 * Figures and tables are never placed there (the column is too narrow).
 */
function takeCoverFlow(firstPage: HTMLElement, blocks: string[], host: HTMLElement, showFirstPageNumber: boolean): string {
  const { box, availablePx, hasBottom } = coverAvailableHeight(firstPage, host, showFirstPageNumber);
  try {
    const cell = coverLeftCell(box);
    const last = cell?.lastElementChild as HTMLElement | null;
    if (!hasBottom || !cell || !last) return '';
    // When the side column is taller than the page the whole cover is scaled
    // down, so the left column may use the side column's full height.
    const limitPx = Math.max(availablePx, box.scrollHeight);
    const style = getComputedStyle(cell);
    const width = cell.clientWidth - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0');
    const usedPx = last.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    // Keep the abstract box's own bottom gap plus the cell padding and a safety line.
    const blankPx = limitPx - usedPx - 14 - parseFloat(style.paddingBottom || '0') - 6;
    if (!(width > 150) || blankPx < 60) return '';

    const measure = document.createElement('div');
    measure.className = 'formatted-body-content formatted-cover-flow';
    measure.style.cssText = `width:${width}px;font-size:10.8px;line-height:1.62;font-family:Georgia,'Times New Roman',serif;`;
    host.appendChild(measure);
    const fits = (html: string) => { measure.innerHTML = html; return measure.scrollHeight <= blankPx; };
    const taken: string[] = [];
    const isHeading = (html: string) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = html.trim();
      const el = tpl.content.firstElementChild;
      return !!el && isHeadingLikeElement(el);
    };
    while (blocks.length) {
      const tpl = document.createElement('template');
      tpl.innerHTML = blocks[0].trim();
      const el = tpl.content.firstElementChild as HTMLElement | null;
      if (!el || !/^(p|h[1-6])$/i.test(el.tagName) || el.querySelector('img, table, figure')) break;
      if (fits(taken.join('') + blocks[0])) { taken.push(blocks.shift()!); continue; }
      if (el.tagName.toLowerCase() === 'p' && !isHeadingLikeElement(el)) {
        measure.innerHTML = taken.join('');
        const remainingPx = blankPx - measure.scrollHeight;
        if (remainingPx > 30) {
          const { first, rest } = splitParagraphFirstFit(el, measure, remainingPx);
          if (first && rest) { taken.push(first); blocks[0] = rest; }
        }
      }
      break;
    }
    // A heading must stay with the text that follows it.
    while (taken.length && isHeading(taken[taken.length - 1])) blocks.unshift(taken.pop()!);
    measure.remove();
    return taken.join('');
  } finally {
    box.remove();
  }
}

export async function buildPagedFormattedArticleHtml(
  html: string,
  options: PaginationOptions = {},
): Promise<string> {
  if (!html.trim()) return html;
  const startPage = Math.max(1, Math.floor(options.startPage ?? 1));
  const showFirstPageNumber = options.showFirstPageNumber ?? true;

  const template = document.createElement('template');
  template.innerHTML = html;
  normalizeArticleCaptions(template.content);
  absolutizeImages(template.content);
  await convertMetafileImages(template.content);

  const existingPages = template.content.querySelectorAll('.formatted-a4-page');
  const firstPage = template.content.querySelector('[data-a4-page="first"], .ww-first-page, [data-formatted-page="first"]') as HTMLElement | null;
  const flowRoot = (
    template.content.querySelector('[data-flow-root="true"] .ww-body-flow') ||
    template.content.querySelector('.ww-body-flow') ||
    template.content.querySelector('[data-flow-root="true"]')
  ) as HTMLElement | null;

  if (existingPages.length && !flowRoot) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8">${pageCss}</head><body>${template.innerHTML}</body></html>`;
  }

  const styleTags = Array.from(template.content.querySelectorAll('style')).map((s) => s.outerHTML).join('');
  const bodyRoot = getBodyRoot(template, firstPage, flowRoot);
  const blocks = topLevelHtml(bodyRoot).filter((block) => block.replace(/<[^>]+>/g, '').trim() || /<(img|table|figure)\b/i.test(block));

  const measureHost = document.createElement('div');
  measureHost.style.cssText = `position:absolute;left:-10000px;top:0;width:${CONTENT_WIDTH_MM}mm;background:#fff;visibility:hidden;pointer-events:none;`;
  const measure = document.createElement('div');
  measure.className = 'formatted-body-content';
  measure.style.cssText = `width:${CONTENT_WIDTH_MM}mm;height:auto;min-height:0;padding-top:4mm;font-size:10.8px;line-height:1.62;font-family:Georgia,'Times New Roman',serif;`;
  measureHost.innerHTML = `${pageCss}${styleTags}`;
  measureHost.appendChild(measure);
  document.body.appendChild(measureHost);
  await waitForImages(template.content);

  // Blank space left under the abstract/keywords box on page 1 is filled with
  // the start of the article body (outside the box); the rest flows to page 2.
  // Only articles formatted with this layout (data-cover-flow) use it, so the
  // page numbers of earlier approved versions never change.
  const coverFlowHtml = firstPage?.getAttribute('data-cover-flow') === 'true'
    ? takeCoverFlow(firstPage!, blocks, measureHost, options.showFirstPageNumber ?? true)
    : '';

  const maxHeightPx = BODY_CONTENT_HEIGHT_MM * MM_TO_PX;
  // Leave a tiny safety margin so the last visible line never bleeds past the page footer.
  const fillThresholdPx = maxHeightPx - 6;
  const pages: string[] = [];
  let current = '';

  const measureHeight = (htmlContent: string): number => {
    measure.innerHTML = htmlContent;
    return measure.scrollHeight;
  };

  const getTag = (block: string): string => {
    const tpl = document.createElement('template');
    tpl.innerHTML = block.trim();
    const el = tpl.content.firstElementChild as HTMLElement | null;
    return el?.tagName.toLowerCase() || '';
  };

  const enqueueBlock = (block: string) => {
    const combined = current + block;
    if (measureHeight(combined) <= maxHeightPx) {
      current = combined;
      return;
    }

    const tag = getTag(block);

    // Paragraph that doesn't fit: split first-fit on current page, push remainder.
    if (tag === 'p' && current.trim()) {
      const remainingPx = Math.max(0, fillThresholdPx - measureHeight(current));
      if (remainingPx > 30) {
        const tpl = document.createElement('template');
        tpl.innerHTML = block.trim();
        const el = tpl.content.firstElementChild as HTMLElement | null;
        if (el) {
          const { first, rest } = splitParagraphFirstFit(el, measure, remainingPx);
          if (first) {
            current += first;
            pages.push(current);
            current = '';
            if (rest) enqueueBlock(rest);
            return;
          }
        }
      }
    }

    // Lists: try to fit some items, push rest.
    if ((tag === 'ul' || tag === 'ol') && current.trim()) {
      const remainingPx = Math.max(0, fillThresholdPx - measureHeight(current));
      if (remainingPx > 40) {
        const tpl = document.createElement('template');
        tpl.innerHTML = block.trim();
        const el = tpl.content.firstElementChild as HTMLElement | null;
        if (el) {
          const parts = splitListIntoElements(el, measure, remainingPx);
          if (parts.length > 1) {
            current += parts[0];
            pages.push(current);
            current = '';
            for (let i = 1; i < parts.length; i++) enqueueBlock(parts[i]);
            return;
          }
        }
      }
    }

    // Tables: try to fit some rows, push rest.
    if (tag === 'table' && current.trim()) {
      const remainingPx = Math.max(0, fillThresholdPx - measureHeight(current));
      if (remainingPx > 60) {
        const tpl = document.createElement('template');
        tpl.innerHTML = block.trim();
        const el = tpl.content.firstElementChild as HTMLElement | null;
        if (el) {
          // Fill the rest of this page, then carry the remaining rows over as
          // ONE table (it only breaks again if it is longer than a full page).
          const { first, rest } = splitTableAtHeight(el, measure, remainingPx);
          if (first && rest) {
            current += first;
            pages.push(current);
            current = '';
            enqueueBlock(rest);
            return;
          }
        }
      }
    }

    // Couldn't split (figure, image, heading, or no useful split point) —
    // push current page and start a new one with this block.
    if (current.trim()) {
      pages.push(current);
      current = '';
    }

    // If the block alone is bigger than a page, slice it into page-sized chunks.
    if (measureHeight(block) > maxHeightPx) {
      const sub = splitOversizedBlock(block, measure, maxHeightPx);
      for (const piece of sub) {
        if (current && measureHeight(current + piece) > maxHeightPx) {
          pages.push(current);
          current = '';
        }
        current += piece;
      }
    } else {
      current = block;
    }
  };

  for (const originalBlock of blocks) {
    // If a single block is bigger than a full page, slice it first. Tables are
    // left whole: enqueueBlock breaks them only where each page ends.
    const candidateBlocks = getTag(originalBlock) !== 'table' && measureHeight(originalBlock) > maxHeightPx
      ? splitOversizedBlock(originalBlock, measure, maxHeightPx)
      : [originalBlock];
    for (const block of candidateBlocks) enqueueBlock(block);
  }

  if (current.trim()) pages.push(current);

  const totalPages = (firstPage ? 1 : 0) + pages.length;
  const lastPageNumber = startPage + totalPages - 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  const computedPageRange = totalPages > 0
    ? (totalPages === 1 ? pad(startPage) : `${pad(startPage)}-${pad(lastPageNumber)}`)
    : pad(startPage);

  // Patch any "Pages <span class='ww-page-range'>…</span>" markers on the cover
  // so the cover always reflects the actual page-range derived from start page
  // and current document length.
  if (firstPage) {
    firstPage.querySelectorAll('.ww-page-range').forEach((el) => {
      el.textContent = computedPageRange;
    });
  }

  let firstPageHtml = '';
  if (firstPage) {
    // Split the cover into the upper block and the fixed bottom block
    // (Received/Revised/Accepted/Published + How to cite + black www bar) so the
    // bottom block always sits at the bottom of page 1 and is never cut off.
    const cover = firstPage.cloneNode(true) as HTMLElement;
    let bottom = cover.querySelector('.ww-cover-bottom') as HTMLElement | null;
    if (!bottom) {
      // Legacy formatted HTML: locate the "HOW TO CITE THIS ARTICLE" block's
      // top-level ancestor and group it with everything after it.
      const cite = Array.from(cover.querySelectorAll<HTMLElement>('div')).find((el) =>
        /HOW TO CITE THIS ARTICLE/i.test(el.textContent || ''),
      );
      let anchor: HTMLElement | null = null;
      let node: HTMLElement | null = cite || null;
      while (node && node.parentElement && node.parentElement !== cover) node = node.parentElement;
      if (node && node.parentElement === cover) anchor = node;
      if (anchor) {
        bottom = cover.ownerDocument.createElement('div');
        bottom.className = 'ww-cover-bottom';
        const rest: ChildNode[] = [];
        let seen = false;
        Array.from(cover.childNodes).forEach((child) => {
          if (child === anchor) seen = true;
          if (seen) rest.push(child);
        });
        rest.forEach((child) => bottom!.appendChild(child));
        cover.appendChild(bottom);
      }
    }

    const bottomHtml = bottom ? bottom.innerHTML : '';
    if (bottom) bottom.remove();
    const flowCell = coverFlowHtml ? coverLeftCell(cover) : null;
    if (flowCell) {
      const flow = cover.ownerDocument.createElement('div');
      flow.className = 'formatted-body-content formatted-cover-flow';
      flow.innerHTML = coverFlowHtml;
      flowCell.appendChild(flow);
    }
    const mainHtml = cover.innerHTML;

    // Measure both blocks at real A4 content width to decide whether the upper
    // block needs a light down-scale to keep everything on one page.
    const coverMeasure = document.createElement('div');
    coverMeasure.style.cssText = `width:${CONTENT_WIDTH_MM}mm;`;
    measureHost.appendChild(coverMeasure);
    coverMeasure.innerHTML = bottomHtml;
    const bottomHeightPx = bottomHtml ? coverMeasure.scrollHeight : 0;
    coverMeasure.innerHTML = mainHtml;
    const mainHeightPx = coverMeasure.scrollHeight;
    coverMeasure.remove();

    const availablePx =
      CONTENT_HEIGHT_MM * MM_TO_PX
      - bottomHeightPx
      - (bottomHtml ? 3 * MM_TO_PX : 0)
      - (showFirstPageNumber ? BODY_FOOTER_MM * MM_TO_PX : 0)
      - 4;
    const scale = mainHeightPx > availablePx && availablePx > 0
      ? Math.max(0.62, availablePx / mainHeightPx)
      : 1;
    const scaledStyle = scale < 1
      ? ` style="transform:scale(${scale.toFixed(4)});width:${(100 / scale).toFixed(3)}%;"`
      : '';

    firstPageHtml = `<section class="formatted-a4-page formatted-cover-page" data-formatted-page="first">
        <div class="formatted-page-content formatted-cover-main">
          <div class="formatted-cover-scale"${scaledStyle}>${mainHtml}</div>
        </div>
        ${bottomHtml ? `<div class="formatted-cover-bottom">${bottomHtml}</div>` : ''}
        ${showFirstPageNumber
          ? `<div class="formatted-page-footer">~ ${startPage} ~</div>`
          : ''}
      </section>`;
  }

  document.body.removeChild(measureHost);


  const bodyStart = startPage + (firstPage ? 1 : 0);
  const bodyPagesHtml = pages.map((content, index) => createBodyPage(content, bodyStart + index)).join('');
  const doc = `<div class="formatted-a4-document">${firstPageHtml}${bodyPagesHtml}</div>`.replace(/<span class="formatted-total-pages">\.\.\.<\/span>/g, `<span class="formatted-total-pages">${totalPages}</span>`);


  return `<!DOCTYPE html><html><head><meta charset="utf-8">${pageCss}${styleTags}</head><body>${doc}</body></html>`;
}

/** Where one PDF/A4 page starts in the editor: the marked element plus how many
 *  non-space characters of it were already printed on earlier pages. */
export interface PageStart { pidx: number; charOffset: number }

export interface PageStartsMap {
  totalPages: number;
  /** One entry per page; null = top of the document (the cover page). */
  pageStarts: Array<PageStart | null>;
}

const countVisibleChars = (el: Element): number => {
  let n = 0;
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if ((node.parentElement as HTMLElement | null)?.closest('.ww-reference-number')) continue;
    n += (node.textContent || '').replace(/\s+/g, '').length;
  }
  return n;
};

/**
 * Runs the SAME pagination as Preview A4 / PDF / Word on HTML whose elements
 * carry PAGE_MARK_ATTR indexes, and reports where each page begins so the
 * editor can show exactly the page numbers the PDF will have.
 */
export async function measureFormattedPageStarts(
  markedHtml: string,
  options: PaginationOptions = {},
): Promise<PageStartsMap> {
  const paged = await buildPagedFormattedArticleHtml(markedHtml, options);
  const doc = new DOMParser().parseFromString(paged, 'text/html');
  const sections = Array.from(doc.querySelectorAll('section.formatted-a4-page'));
  const printed = new Map<string, number>();
  const pageStarts: Array<PageStart | null> = [];
  for (const section of sections) {
    const isCover = section.classList.contains('formatted-cover-page');
    const content = section.querySelector('.formatted-body-content') || section;
    const first = content.querySelector(`[${PAGE_MARK_ATTR}]`);
    const key = first?.getAttribute(PAGE_MARK_ATTR);
    pageStarts.push(!isCover && key != null ? { pidx: Number(key), charOffset: printed.get(key) || 0 } : null);
    content.querySelectorAll(`[${PAGE_MARK_ATTR}]`).forEach((el) => {
      const k = el.getAttribute(PAGE_MARK_ATTR)!;
      printed.set(k, (printed.get(k) || 0) + countVisibleChars(el));
    });
  }
  return { totalPages: Math.max(1, sections.length), pageStarts };
}
