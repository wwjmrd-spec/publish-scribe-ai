import DOMPurify from 'dompurify';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { GlassCard } from '@/components/layout/GlassCard';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import {
  Save, CheckCircle, X, Eye, Bold, Italic, Underline,
  AlignLeft, AlignCenter, AlignRight, AlignJustify,
  List, ListOrdered, Undo, Redo, Strikethrough,
  Table2, Columns2, Columns3, LayoutGrid, Minus, Plus,
  Trash2, PaintBucket, Grid3X3, SeparatorHorizontal, Hash,
  ImageIcon, Crop, MoveVertical, Palette, Eraser, Send, Users,
  Subscript, Superscript, Sigma, Maximize2, Minimize2,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { buildPagedFormattedArticleHtml, measureFormattedPageStarts, removeDuplicateFrontMatter, PAGE_MARK_ATTR, type PageStartsMap } from '@/lib/formattedArticlePagination';
import { downloadFormattedAsPdf, downloadFormattedAsDocx, buildFormattedPdfBlob } from '@/lib/exportFormattedArticle';
import { resolveEdgeFunctionError } from '@/lib/edgeFunctionError';
import { saveFormattedArticle } from '@/lib/saveFormattedArticle';
import { approveFinalVersion } from '@/lib/approveFinalVersion';
import { UpdateAuthorDetailsDialog, type AuthorDetail } from '@/components/admin/UpdateAuthorDetailsDialog';
import { convertMetafileImages } from '@/lib/metafileImages';
import { normalizeArticleCaptions } from '@/lib/articleCaptions';


interface ArticleContentEditorProps {
  articleId: string;
  initialContent: string;
  articleTitle: string;
  referenceNumber: string;
  onClose: () => void;
  /** Default 'admin'. In 'author' mode the editor shows a red-highlight banner
   *  and replaces the admin Approve flow with a "Send Corrections to Admin" button. */
  mode?: 'admin' | 'author';
  /** Used to populate notification emails when the author sends corrections. */
  articleMeta?: { authorName?: string; authorEmail?: string };
}

// A4 content area inside the editor: 210mm wide, page break visualised every 297mm.
// The iframe body gets a repeating linear-gradient that paints a faint divider every page.
const PAGE_HEIGHT_MM = 297;
const EDITOR_STYLES = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { background: transparent; }
  body {
    font-family: 'Times New Roman', Times, serif;
    font-size: 12px;
    line-height: var(--ww-line-height, 1.6);
    color: #000;
    /* Page breaks are drawn by the page-number overlay at the exact places
       the PDF / Preview A4 pages break, not at fixed 297mm steps. */
    background: #ffffff;
    padding: 0;
    margin: 0;
    min-height: ${PAGE_HEIGHT_MM}mm;
  }
  body:focus { outline: none; }
  h1 { font-size: 16px; text-align: center; margin: 12px 0; font-weight: bold; }
  h2 { font-size: 14px; margin: 16px 0 8px; font-weight: bold; }
  h3 { font-size: 13px; margin: 12px 0 6px; font-weight: bold; }
  p { text-align: justify; font-size: 11px; line-height: var(--ww-line-height, 1.6); margin: var(--ww-para-spacing, 4px) 0; }
  strong { font-weight: bold; }
  em { font-style: italic; }
  ul, ol { margin: 4px 0 4px 20px; font-size: 11px; }
  li { margin: var(--ww-para-spacing, 2px) 0; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0; }
  td, th { border: 1px solid #999; padding: 4px 6px; font-size: 10px; min-width: 30px; }
  th { background: #f0f0f0; font-weight: bold; }
  hr { border: none; border-top: 1px solid #ccc; margin: 12px 0; }
  a { color: #0066cc; }
  img { max-width: 100%; cursor: pointer; }
  img.ww-selected { outline: 2px solid #2563eb; outline-offset: 2px; }
  figure { margin: 8px 0; text-align: center; }
  .ww-img-wrap { display: inline-block; position: relative; max-width: 100%; }
  .ww-img-wrap.ww-cropped { overflow: hidden; }
  .layout-two-col { column-count: 2; column-gap: 16px; }
  .layout-three-col { column-count: 3; column-gap: 12px; }
  .layout-sidebar-left { display: flex; gap: 12px; }
  .layout-sidebar-left > div:first-child { flex: 1; }
  .layout-sidebar-left > div:last-child { flex: 2; }
  .layout-sidebar-right { display: flex; gap: 12px; }
  .layout-sidebar-right > div:first-child { flex: 2; }
  .layout-sidebar-right > div:last-child { flex: 1; }
  table.table-bordered td, table.table-bordered th { border: 2px solid #333; }
  table.table-minimal td, table.table-minimal th { border: none; border-bottom: 1px solid #ddd; }
  table.table-striped tr:nth-child(even) td { background: #f9f9f9; }
  table.table-colored th { background: #2c7a7b; color: #fff; }
  .page-break {
    page-break-before: always; break-before: page;
    border: none; border-top: 2px dashed #e74c3c; margin: 20px 0; position: relative;
  }
  .page-break::after {
    content: '— Page Break —'; position: absolute; top: -10px; left: 50%;
    transform: translateX(-50%); background: #fff; padding: 0 8px;
    font-size: 10px; color: #e74c3c; font-family: Arial, sans-serif; font-weight: bold;
  }
  sub, sup { font-size: 0.72em; line-height: 0; position: relative; vertical-align: baseline; }
  sup { top: -0.48em; }
  sub { bottom: -0.22em; }
  .ww-equation {
    display: inline-block; max-width: 100%; padding: 1px 4px; margin: 0 1px;
    font-family: 'Cambria Math', 'STIX Two Math', 'Times New Roman', serif;
    white-space: nowrap; vertical-align: middle; border-radius: 3px;
  }
  .ww-equation:hover { background: #eff6ff; outline: 1px solid #93c5fd; }
  .ww-equation .ww-frac { display:inline-flex; flex-direction:column; text-align:center; vertical-align:middle; line-height:1.05; margin:0 2px; }
  .ww-equation .ww-frac-num { border-bottom:1px solid currentColor; padding:0 2px 1px; }
  .ww-equation .ww-frac-den { padding:1px 2px 0; }
`;

// Real point sizes — applied as inline `font-size: Npt` on the SELECTED text only,
// so the same value carries into the A4 preview, PDF and galley proof.
const FONT_SIZES = ['8', '9', '10', '10.5', '11', '12', '14', '16', '18', '20', '24', '28', '32'];


// A4 dimensions in mm
const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 15;
const FOOTER_HEIGHT_MM = 10;
const CONTENT_HEIGHT_MM = A4_HEIGHT_MM - (MARGIN_MM * 2) - FOOTER_HEIGHT_MM;

/** Swatch palette for text colour (10 per row). */
const TEXT_COLOR_PALETTE = [
  '#000000', '#1f2937', '#374151', '#6b7280', '#9ca3af', '#d1d5db', '#ffffff', '#7f1d1d', '#dc2626', '#ef4444',
  '#ea580c', '#f59e0b', '#eab308', '#65a30d', '#15803d', '#059669', '#0d9488', '#0891b2', '#1d4ed8', '#1e3a8a',
  '#4f46e5', '#7c3aed', '#a21caf', '#c026d3', '#db2777', '#be123c', '#78350f', '#065f46', '#0f172a', '#3f3f46',
];

/** Swatch palette for highlight / background colour. */
const HIGHLIGHT_PALETTE = [
  '#fef08a', '#fde68a', '#fecaca', '#fbcfe8', '#e9d5ff', '#c7d2fe', '#bfdbfe', '#a7f3d0', '#d9f99d', '#e5e7eb',
];


function contentWithoutOverlay(body: HTMLElement | null | undefined): string {
  if (!body) return '';
  const clone = body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('#ww-page-num-overlay').forEach((n) => n.remove());
  return clone.innerHTML;
}

/** Vertical position (iframe document coordinates) where a PDF page starts:
 *  the marked element's top, or the line holding its `charOffset`-th visible
 *  character when the element was split across pages. */
function pageStartY(doc: Document, el: Element, charOffset: number): number {
  const scrollY = doc.defaultView?.scrollY || 0;
  const top = el.getBoundingClientRect().top + scrollY;
  if (!charOffset) return top;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = charOffset;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = (node as Text).data;
    for (let i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue;
      if (remaining === 0) {
        const range = doc.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getBoundingClientRect();
        return rect.height ? rect.top + scrollY : top;
      }
      remaining--;
    }
  }
  return top;
}

export function ArticleContentEditor({
  articleId, initialContent, articleTitle, referenceNumber, onClose,
  mode = 'admin', articleMeta,
}: ArticleContentEditorProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState(false);
  const [correctionsSent, setCorrectionsSent] = useState(false);
  const correctionsSentRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string>('');
  const [previewBuilding, setPreviewBuilding] = useState(false);
  const [ready, setReady] = useState(false);
  const [columns, setColumns] = useState<1 | 2 | 3>(1);
  const [lineHeight, setLineHeight] = useState<string>('1.6');
  const [paraSpacing, setParaSpacing] = useState<string>('4');
  const [fontPt, setFontPt] = useState<string>('11');

  const [startPage, setStartPage] = useState<number>(1);
  const [pageCount, setPageCount] = useState<number>(1);
  const [autoFilledStart, setAutoFilledStart] = useState<boolean>(false);
  const [currentIssue, setCurrentIssue] = useState<string>(() => String(new Date().getMonth() + 1));
  const [selectedImg, setSelectedImg] = useState<HTMLImageElement | null>(null);
  /** Page range explicitly saved by the admin. Once set, it is FINAL and is
   *  reused verbatim on approve/send — never recomputed. Cleared only when the
   *  admin edits the Page # input again. */
  const [savedPageRange, setSavedPageRange] = useState<string | null>(null);
  const [formattingApproved, setFormattingApproved] = useState<boolean>(false);
  const [showAuthorDetails, setShowAuthorDetails] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showEquationEditor, setShowEquationEditor] = useState(false);
  const [equationSource, setEquationSource] = useState('E = mc^2');
  const savedSelectionRef = useRef<Range | null>(null);
  const editingEquationRef = useRef<HTMLElement | null>(null);
  const editorShellRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  /** Replace ONLY the author block (names + affiliations + copyright name) inside the
   *  already formatted article. Nothing else is touched, so no re-formatting is needed. */
  const applyAuthorDetails = useCallback(async (authors: AuthorDetail[], opts: { showEmails: boolean } = { showEmails: false }) => {
    const doc = iframeRef.current?.contentDocument;
    const body = doc?.body;
    if (!doc || !body) throw new Error('Editor is not ready');

    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const orcidBadge = (id: string) =>
      !id.trim() ? '' :
      `<span class="ww-orcid" data-orcid="${esc(id.trim())}" style="display:inline-flex;align-items:center;gap:3px;white-space:nowrap;"><img src="https://orcid.org/sites/default/files/images/orcid_16x16.png" alt="ORCID iD" style="width:11px;height:11px;display:inline-block;vertical-align:middle;" /><a href="https://orcid.org/${esc(id.trim())}" style="color:#a6ce39;text-decoration:none;font-size:9px;">${esc(id.trim())}</a></span>`;

    const emailOf = (a: AuthorDetail) => (opts.showEmails ? (a.email || '').trim() : '');
    const hasNote = (a: AuthorDetail) => !!(a.affiliation.trim() || emailOf(a));
    const namesHtml = authors
      .filter(a => a.name.trim())
      .map((a, i) => `${esc(a.name.trim())}${hasNote(a) ? `<sup>${i + 1}</sup>` : ''}`)
      .join(', ');

    const affilHtml = authors
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => hasNote(a))
      .map(({ a, i }) => {
        const aff = esc(a.affiliation.trim());
        const email = emailOf(a);
        const emailHtml = email
          ? `${aff ? ', ' : ''}<span class="ww-author-email">Email: <a href="mailto:${esc(email)}" style="color:#1e3a8a;text-decoration:none;">${esc(email)}</a></span>`
          : '';
        return `<p class="ww-affil" data-author-index="${i + 1}" style="font-size:8px;line-height:1.4;margin:0;color:#334155;"><sup>${i + 1}</sup> ${aff}${emailHtml}${a.orcid.trim() ? ` ${orcidBadge(a.orcid)}` : ''}</p>`;
      })
      .join('');

    // 1. Author names line — tagged with .ww-authors, or detected by the formatter's blue style.
    let authorP = body.querySelector<HTMLElement>('p.ww-authors');
    if (!authorP) {
      authorP = Array.from(body.querySelectorAll<HTMLElement>('p')).find((p) =>
        /color:\s*#1e3a8a/i.test(p.getAttribute('style') || '') && /font-weight:\s*(600|bold)/i.test(p.getAttribute('style') || '')
      ) || null;
    }
    if (!authorP) throw new Error('Author line not found in the formatted article');
    authorP.classList.add('ww-authors');
    authorP.innerHTML = namesHtml;

    // 2. Affiliation lines
    const existing = Array.from(body.querySelectorAll<HTMLElement>('p.ww-affil'));
    if (existing.length) {
      existing[0].insertAdjacentHTML('beforebegin', affilHtml);
      existing.forEach((el) => el.remove());
    } else if (affilHtml) {
      authorP.insertAdjacentHTML('afterend', affilHtml);
    }

    // 3. Copyright / citation lines that carry the corresponding author's name
    const primaryName = authors[0]?.name.trim();
    if (primaryName) {
      body.querySelectorAll<HTMLElement>('.ww-copyright-author, .ww-citation-authors').forEach((el) => {
        el.textContent = primaryName;
      });
    }

    renderPageNumbersRef.current?.();
    scheduleMeasureRef.current(200);

    await saveFormattedArticle(articleId, { formatted_content: contentWithoutOverlay(body) });
  }, [articleId]);


  // Keep a ref to startPage so the resize handler always reads the latest value
  const startPageRef = useRef(1);
  useEffect(() => { startPageRef.current = startPage; }, [startPage]);

  const renderPageNumbersRef = useRef<() => void>(() => {});
  /** Real page layout from the PDF pagination; null until first measured. */
  const pageMapRef = useRef<PageStartsMap | null>(null);
  const [pagesMeasured, setPagesMeasured] = useState(false);
  const measureSeqRef = useRef(0);
  const measureTimerRef = useRef<number | undefined>(undefined);

  /** Paginate the current content exactly like Preview A4 / PDF and remember
   *  where every page starts, so editor page numbers match the PDF. */
  const measurePages = useCallback(async () => {
    const body = iframeRef.current?.contentDocument?.body;
    if (!body) return;
    const seq = ++measureSeqRef.current;
    const clone = body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('#ww-page-num-overlay').forEach((n) => n.remove());
    clone.querySelectorAll('*').forEach((el, i) => el.setAttribute(PAGE_MARK_ATTR, String(i)));
    try {
      const map = await measureFormattedPageStarts(clone.innerHTML, { startPage: 1, showFirstPageNumber: true });
      if (seq !== measureSeqRef.current) return;
      pageMapRef.current = map;
      setPageCount(map.totalPages);
      setPagesMeasured(true);
      renderPageNumbersRef.current?.();
    } catch (e) {
      console.warn('Page measurement failed', e);
    }
  }, []);
  const scheduleMeasureRef = useRef<(delay?: number) => void>(() => {});
  scheduleMeasureRef.current = (delay = 1500) => {
    window.clearTimeout(measureTimerRef.current);
    measureTimerRef.current = window.setTimeout(() => { void measurePages(); }, delay);
  };
  useEffect(() => () => window.clearTimeout(measureTimerRef.current), []);

  // Auto-continue page numbers from the last published article OF THE SAME ISSUE
  // (= same publication month). When a new issue/month starts, numbering resets to 1.
  // Admin can still override by typing a new value into the Page # input.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // 1. Find which issue this article belongs to. Fall back to current month.
        const { data: thisArticle } = await supabase
          .from('articles')
          .select('issue,page_number,formatting_status')
          .eq('id', articleId)
          .maybeSingle();
        const issue =
          ((thisArticle as any)?.issue && String((thisArticle as any).issue).trim()) ||
          String(new Date().getMonth() + 1);
        if (cancelled) return;
        setCurrentIssue(issue);
        setFormattingApproved(((thisArticle as any)?.formatting_status || '') === 'approved');

        // If this article already has a saved page range, that value is FINAL.
        const ownRange = ((thisArticle as any)?.page_number || '').toString().trim();
        if (ownRange) {
          const nums = ownRange.match(/\d+/g);
          if (nums?.length) {
            setStartPage(Math.max(1, parseInt(nums[0], 10) || 1));
            setSavedPageRange(ownRange);
            setAutoFilledStart(true);
            return;
          }
        }

        // 2. Look only at previously published articles in the SAME issue.
        const { data } = await supabase
          .from('articles')
          .select('page_number,status,id,issue')
          .eq('issue', issue)
          .in('status', ['published', 'published_to_wwjmrd', 'free', 'paid', 'galley_proof_sent', 'galley_proof_approved'] as any)
          .neq('id', articleId)
          .not('page_number', 'is', null)
          .limit(500);
        if (cancelled) return;

        let maxEnd = 0;
        for (const row of (data || []) as any[]) {
          const pn: string = (row.page_number || '').toString();
          const nums = pn.match(/\d+/g);
          if (!nums || !nums.length) continue;
          const last = parseInt(nums[nums.length - 1], 10);
          if (Number.isFinite(last) && last > maxEnd) maxEnd = last;
        }
        if (!cancelled && !autoFilledStart) {
          // New issue (no prior articles) → start at 1. Otherwise continue from last end + 1.
          setStartPage(maxEnd > 0 ? maxEnd + 1 : 1);
          setAutoFilledStart(true);
        }
      } catch {/* ignore */}
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId]);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const onLoad = () => {
      const doc = iframe.contentDocument;
      if (!doc) return;
      doc.open();
      doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${EDITOR_STYLES}</style></head><body contenteditable="true">${DOMPurify.sanitize(initialContent, { ADD_TAGS: ['math', 'semantics', 'annotation'], ADD_ATTR: ['contenteditable', 'data-latex', 'data-orcid', 'data-author-index', 'data-page'] })}</body></html>`);
      doc.close();
      normalizeArticleCaptions(doc.body);
      // Articles formatted earlier can still carry the manuscript's own copy of
      // the authors/affiliations/abstract; show them once, as the PDF does.
      const editorFlow = doc.body.querySelector('.ww-body-flow') as HTMLElement | null;
      if (editorFlow) removeDuplicateFrontMatter(editorFlow, doc.body.querySelector('[data-a4-page="first"], .ww-first-page') as HTMLElement | null);
      void convertMetafileImages(doc.body);

      doc.body.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        doc.body.querySelectorAll('img.ww-selected').forEach((n) => n.classList.remove('ww-selected'));
        if (target?.tagName === 'IMG') {
          (target as HTMLImageElement).classList.add('ww-selected');
          setSelectedImg(target as HTMLImageElement);
        } else {
          setSelectedImg(null);
        }
      });
      doc.body.addEventListener('dblclick', (e) => {
        const equation = (e.target as HTMLElement)?.closest?.('.ww-equation') as HTMLElement | null;
        if (!equation) return;
        editingEquationRef.current = equation;
        setEquationSource(equation.getAttribute('data-equation') || equation.textContent || '');
        setShowEquationEditor(true);
      });

      // Page-number overlay: one absolutely-positioned label per A4 page,
      // mirroring the dashed page-break background. Stays in sync with content
      // height and the admin's "Start page #" input.
      // Older saves may still contain a stale overlay — drop it first.
      doc.querySelectorAll('#ww-page-num-overlay').forEach((n) => n.remove());
      const overlay = doc.createElement('div');
      overlay.id = 'ww-page-num-overlay';
      overlay.setAttribute('contenteditable', 'false');
      overlay.style.cssText = 'position:absolute;top:0;left:0;width:100%;pointer-events:none;z-index:5;';
      doc.body.style.position = 'relative';
      doc.body.appendChild(overlay);

      const renderPageNumbers = () => {
        // 1mm = 3.7795275591px (CSS spec). Use this to translate mm → px.
        const mmToPx = 3.7795275591;
        const pageHeightPx = PAGE_HEIGHT_MM * mmToPx;
        // IMPORTANT: clear the overlay before measuring. Absolutely-positioned
        // children still contribute to the parent's scrollHeight, so leaving
        // stale labels in place pins the height at the old (larger) value.
        overlay.innerHTML = '';
        overlay.style.height = '0px';
        const contentHeight = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight);
        const start = startPageRef.current || 1;
        const map = pageMapRef.current;

        // Page start positions: measured from the real PDF pagination when
        // available, otherwise a rough estimate until the first measurement.
        let tops: number[];
        if (map) {
          const live = Array.from(doc.body.querySelectorAll('*')).filter((el) => !overlay.contains(el));
          tops = map.pageStarts.map((ps, i) => {
            if (i === 0) return 0;
            const el = ps ? live[ps.pidx] : undefined;
            return el ? pageStartY(doc, el, ps!.charOffset) : NaN;
          });
        } else {
          const pages = Math.max(1, Math.ceil(contentHeight / pageHeightPx));
          tops = Array.from({ length: pages }, (_, i) => i * pageHeightPx);
          setPageCount((prev) => (prev === pages ? prev : pages));
        }

        const label = (top: number, n: number) =>
          `<div style="position:absolute;left:0;right:0;top:${Math.max(0, top)}px;text-align:center;font-family:'Times New Roman',serif;font-size:10px;color:#475569;">— ${n} —</div>`;
        let html = '';
        let prevTop = 0;
        for (let i = 0; i < tops.length; i++) {
          const top = tops[i];
          if (i > 0 && Number.isFinite(top) && top >= prevTop) {
            // Footer of the previous page, then the break line + new page tag.
            // Break line with "end of page N / start of page N+1" sitting on it.
            html += `<div style="position:absolute;left:0;right:0;top:${top - 6}px;border-top:1px dashed #64748b;"></div>`;
            html += `<div style="position:absolute;left:50%;transform:translateX(-50%);top:${top - 12}px;padding:0 6px;background:#fff;white-space:nowrap;font-family:Arial,sans-serif;font-size:9px;line-height:11px;color:#475569;">— ${start + i - 1} — &nbsp;|&nbsp; Page ${start + i}</div>`;
            prevTop = top;
          }
        }
        html += label(contentHeight - 16, start + tops.length - 1);
        overlay.innerHTML = html;
      };
      renderPageNumbersRef.current = renderPageNumbers;

      // Auto-grow the iframe to its content height so the paged background
      // shows full A4 pages instead of one long scrollable block.
      const resize = () => {
        renderPageNumbers();
        scheduleMeasureRef.current();
        const h = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight);
        iframe.style.height = `${h + 24}px`;
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(doc.body);
      doc.body.addEventListener('input', resize);

      setReady(true);
      scheduleMeasureRef.current(300);
    };
    iframe.addEventListener('load', onLoad);
    iframe.src = 'about:blank';
    return () => iframe.removeEventListener('load', onLoad);
  }, [initialContent]);

  useEffect(() => {
    const body = iframeRef.current?.contentDocument?.body;
    if (!body) return;
    renderPageNumbersRef.current?.();

    // Keep the banner "Pages NN-NN" baked into the formatted HTML in sync with
    // the admin's Page # input and the live page count. Pads to 2 digits like
    // the formatter ("01-10") and falls back to a single number for 1-page docs.
    const start = Math.max(1, startPage || 1);
    const end = start + Math.max(1, pageCount) - 1;
    const pad = (n: number) => String(n).padStart(2, '0');
    const rangeText = end > start ? `${pad(start)}-${pad(end)}` : pad(start);
    body.querySelectorAll<HTMLElement>('.ww-page-range').forEach((el) => {
      if (el.textContent !== rangeText) el.textContent = rangeText;
    });
  }, [ready, startPage, pageCount]);



  // Saved / exported HTML never includes the editor-only page-number overlay.
  const getContent = useCallback(() => contentWithoutOverlay(iframeRef.current?.contentDocument?.body), []);

  const execCmd = useCallback((cmd: string, value?: string) => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    // Ensure iframe has focus before executing commands
    iframeRef.current?.contentWindow?.focus();
    doc.execCommand(cmd, false, value);
  }, []);

  /** Current selection inside the editor iframe, or null when nothing is selected. */
  const getSelectionRange = useCallback((): Range | null => {
    const doc = iframeRef.current?.contentDocument;
    const win = iframeRef.current?.contentWindow;
    if (!doc || !win) return null;
    const sel = win.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!doc.body.contains(range.commonAncestorContainer)) return null;
    return range;
  }, []);

  /** Wrap ONLY the selected text in a span carrying inline styles (font-size in pt, etc.). */
  const applyInlineStyleToSelection = useCallback((styles: Record<string, string>) => {
    const doc = iframeRef.current?.contentDocument;
    const range = getSelectionRange();
    if (!doc || !range) { toast.error('Select the text you want to change first'); return; }
    const span = doc.createElement('span');
    Object.entries(styles).forEach(([k, v]) => span.style.setProperty(k, v));
    try {
      span.appendChild(range.extractContents());
      // Clear conflicting font-size from nested spans/font tags inside the selection.
      span.querySelectorAll<HTMLElement>('[style*="font-size"], font[size]').forEach((el) => {
        el.style.removeProperty('font-size');
        el.removeAttribute('size');
      });
      range.insertNode(span);
      const win = iframeRef.current?.contentWindow;
      const sel = win?.getSelection();
      if (sel) { sel.removeAllRanges(); const r = doc.createRange(); r.selectNodeContents(span); sel.addRange(r); }
    } catch {
      toast.error('Could not apply to this selection — try selecting inside a single paragraph');
      return;
    }
    renderPageNumbersRef.current?.();
  }, [getSelectionRange]);

  /** Apply block-level styles (line height / paragraph gap) to the selected blocks only. */
  const applyBlockStyleToSelection = useCallback((styles: Record<string, string>) => {
    const doc = iframeRef.current?.contentDocument;
    const range = getSelectionRange();
    if (!doc || !range) { toast.error('Select the text you want to change first'); return; }
    const blocks = Array.from(
      doc.body.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, td, th, div'),
    ).filter((el) => {
      if (!range.intersectsNode(el)) return false;
      // Only leaf-ish blocks, so we don't restyle whole wrappers.
      return !el.querySelector('p, li, h1, h2, h3, h4, h5, h6');
    });
    const targets = blocks.length
      ? blocks
      : ([(range.commonAncestorContainer.nodeType === 1
          ? range.commonAncestorContainer
          : range.commonAncestorContainer.parentElement) as HTMLElement].filter(Boolean));
    if (!targets.length) { toast.error('Select the text you want to change first'); return; }
    targets.forEach((el) => Object.entries(styles).forEach(([k, v]) => el.style.setProperty(k, v)));
    renderPageNumbersRef.current?.();
  }, [getSelectionRange]);



  const insertHtmlAtCursor = useCallback((html: string) => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    doc.execCommand('insertHTML', false, html);
  }, []);

  const renderEquation = useCallback((source: string) => {
    const esc = (value: string) => value
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const greek: Record<string, string> = {
      alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ',
      pi: 'π', rho: 'ρ', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
    };
    let html = esc(source.trim());
    html = html.replace(/\\(alpha|beta|gamma|delta|theta|lambda|mu|pi|rho|sigma|phi|omega|Delta|Sigma|Omega)\b/g, (_, key) => greek[key] || key);
    html = html.replace(/\\(times|cdot|pm|le|ge|neq|infty|sum|prod)\b/g, (_, key) => ({ times: '×', cdot: '·', pm: '±', le: '≤', ge: '≥', neq: '≠', infty: '∞', sum: '∑', prod: '∏' }[key] || key));
    html = html.replace(/\\sqrt\{([^{}]+)\}/g, '√<span style="text-decoration:overline">$1</span>');
    html = html.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '<span class="ww-frac"><span class="ww-frac-num">$1</span><span class="ww-frac-den">$2</span></span>');
    html = html.replace(/\^\{([^{}]+)\}|\^([A-Za-z0-9+\-]+)/g, '<sup>$1$2</sup>');
    html = html.replace(/_\{([^{}]+)\}|_([A-Za-z0-9+\-]+)/g, '<sub>$1$2</sub>');
    return html;
  }, []);

  const openEquationEditor = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    const selection = iframeRef.current?.contentWindow?.getSelection();
    savedSelectionRef.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    editingEquationRef.current = null;
    setEquationSource(selection && !selection.isCollapsed ? selection.toString() : 'E = mc^2');
    setShowEquationEditor(true);
    doc?.body.blur();
  }, []);

  const applyEquation = useCallback(() => {
    const source = equationSource.trim();
    if (!source) { toast.error('Enter an equation first'); return; }
    const doc = iframeRef.current?.contentDocument;
    const win = iframeRef.current?.contentWindow;
    if (!doc || !win) return;
    const equationHtml = renderEquation(source);
    const existing = editingEquationRef.current;
    if (existing && doc.body.contains(existing)) {
      existing.setAttribute('data-equation', source);
      existing.innerHTML = equationHtml;
    } else {
      const selection = win.getSelection();
      const saved = savedSelectionRef.current;
      if (selection && saved && doc.body.contains(saved.commonAncestorContainer)) {
        selection.removeAllRanges();
        selection.addRange(saved);
      }
      const sourceAttr = source.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      doc.execCommand('insertHTML', false, `<span class="ww-equation" data-equation="${sourceAttr}" contenteditable="false">${equationHtml}</span>&nbsp;`);
    }
    renderPageNumbersRef.current?.();
    editingEquationRef.current = null;
    savedSelectionRef.current = null;
    setShowEquationEditor(false);
  }, [equationSource, renderEquation]);

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === editorShellRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement === editorShellRef.current) await document.exitFullscreen();
      else if (editorShellRef.current?.requestFullscreen) await editorShellRef.current.requestFullscreen();
      else setIsFullscreen((value) => !value);
    } catch {
      setIsFullscreen((value) => !value);
    }
  }, []);

  const resizeSelectedImage = useCallback((widthPct: number) => {
    if (!selectedImg) { toast.error('Click an image first'); return; }
    selectedImg.style.width = `${widthPct}%`;
    selectedImg.style.height = 'auto';
    selectedImg.removeAttribute('width');
    selectedImg.removeAttribute('height');
  }, [selectedImg]);

  const cropSelectedImage = useCallback((aspect: string) => {
    if (!selectedImg) { toast.error('Click an image first'); return; }
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    let wrap = selectedImg.closest('.ww-img-wrap') as HTMLElement | null;
    if (!wrap) {
      wrap = doc.createElement('span');
      wrap.className = 'ww-img-wrap';
      selectedImg.parentNode?.insertBefore(wrap, selectedImg);
      wrap.appendChild(selectedImg);
    }
    if (aspect === 'none') {
      wrap.classList.remove('ww-cropped');
      wrap.style.aspectRatio = '';
      selectedImg.style.height = 'auto';
      (selectedImg.style as any).objectFit = '';
    } else {
      wrap.classList.add('ww-cropped');
      wrap.style.aspectRatio = aspect;
      selectedImg.style.width = '100%';
      selectedImg.style.height = '100%';
      (selectedImg.style as any).objectFit = 'cover';
    }
  }, [selectedImg]);

  const removeSelectedImage = useCallback(() => {
    if (!selectedImg) { toast.error('Click an image first'); return; }
    const wrap = selectedImg.closest('.ww-img-wrap');
    (wrap || selectedImg).remove();
    setSelectedImg(null);
  }, [selectedImg]);

  const insertTable = useCallback((rows: number, cols: number, style?: string) => {
    const cls = style ? ` class="${style}"` : '';
    let html = `<table${cls}>`;
    for (let r = 0; r < rows; r++) {
      html += '<tr>';
      for (let c = 0; c < cols; c++) {
        html += r === 0 ? '<th>&nbsp;</th>' : '<td>&nbsp;</td>';
      }
      html += '</tr>';
    }
    html += '</table>';
    insertHtmlAtCursor(html);
  }, [insertHtmlAtCursor]);

  const insertLayout = useCallback((type: string) => {
    const layouts: Record<string, string> = {
      'two-col': '<div class="layout-two-col"><p>Column 1 content</p><p>Column 2 content</p></div>',
      'three-col': '<div class="layout-three-col"><p>Column 1</p><p>Column 2</p><p>Column 3</p></div>',
      'sidebar-left': '<div class="layout-sidebar-left"><div><p>Sidebar</p></div><div><p>Main content</p></div></div>',
      'sidebar-right': '<div class="layout-sidebar-right"><div><p>Main content</p></div><div><p>Sidebar</p></div></div>',
    };
    if (layouts[type]) insertHtmlAtCursor(layouts[type]);
  }, [insertHtmlAtCursor]);

  const tableAction = useCallback((action: string) => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const sel = doc.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const node = sel.anchorNode;
    const td = (node as HTMLElement)?.closest?.('td,th') || (node?.parentElement as HTMLElement)?.closest?.('td,th');
    if (!td) { toast.error('Place cursor inside a table cell first'); return; }
    const tr = td.closest('tr');
    const table = td.closest('table');
    if (!tr || !table) return;

    const colIndex = Array.from(tr.children).indexOf(td);

    if (action === 'add-row-above' || action === 'add-row-below') {
      const newRow = doc.createElement('tr');
      for (let i = 0; i < tr.children.length; i++) {
        const cell = doc.createElement('td');
        cell.innerHTML = '&nbsp;';
        newRow.appendChild(cell);
      }
      if (action === 'add-row-above') tr.parentNode?.insertBefore(newRow, tr);
      else tr.parentNode?.insertBefore(newRow, tr.nextSibling);
    } else if (action === 'add-col-left' || action === 'add-col-right') {
      table.querySelectorAll('tr').forEach(row => {
        const cell = doc.createElement(row.children[0]?.tagName === 'TH' ? 'th' : 'td');
        cell.innerHTML = '&nbsp;';
        const ref = row.children[colIndex];
        if (action === 'add-col-left') row.insertBefore(cell, ref);
        else row.insertBefore(cell, ref?.nextSibling || null);
      });
    } else if (action === 'delete-row') {
      if (table.querySelectorAll('tr').length <= 1) table.remove();
      else tr.remove();
    } else if (action === 'delete-col') {
      table.querySelectorAll('tr').forEach(row => {
        row.children[colIndex]?.remove();
      });
      if (table.querySelector('tr')?.children.length === 0) table.remove();
    } else if (action === 'delete-table') {
      table.remove();
    } else if (action === 'toggle-header-row') {
      const firstRow = table.querySelector('tr');
      if (!firstRow) return;
      const allTh = Array.from(firstRow.children).every((c) => c.tagName === 'TH');
      Array.from(firstRow.children).forEach((cell) => {
        const newTag = allTh ? 'td' : 'th';
        const replacement = doc.createElement(newTag);
        replacement.innerHTML = cell.innerHTML;
        for (const attr of Array.from(cell.attributes)) replacement.setAttribute(attr.name, attr.value);
        cell.replaceWith(replacement);
      });
    } else if (action.startsWith('style-')) {
      const style = action.replace('style-', '');
      table.className = style;
    }
  }, []);

  /** Apply a foreground colour to current selection (foreColor execCommand). */
  const applyColor = useCallback((color: string) => {
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentDocument?.execCommand('foreColor', false, color);
  }, []);

  /** Apply a background/highlight colour to current selection. */
  const applyHighlight = useCallback((color: string) => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    iframeRef.current?.contentWindow?.focus();
    if (!doc.execCommand('hiliteColor', false, color)) {
      doc.execCommand('backColor', false, color);
    }
  }, []);


  /** Strip every red-coloured run added by the author. Looks for span/font
   *  elements with red-ish foreground (style="color:red", color="red",
   *  rgb(255,0,0), or hex #ff0000/#f00) and unwraps them. Admin uses this to
   *  clean up the editor after reviewing author corrections. */
  const clearRedHighlights = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const isRed = (val?: string | null) => {
      if (!val) return false;
      const v = val.trim().toLowerCase().replace(/\s+/g, '');
      return /^(red|#dc2626|#ff0000|#f00|rgb\(255,0,0\)|rgba\(255,0,0,[\d.]+\)|rgb\(220,38,38\))$/.test(v);
    };
    let stripped = 0;
    // 1) <span>/<font> with red FOREGROUND
    doc.body.querySelectorAll<HTMLElement>('span,font').forEach((el) => {
      const styleColor = el.style?.color || '';
      const attrColor = el.getAttribute('color') || '';
      if (isRed(styleColor) || isRed(attrColor)) {
        if (el.tagName === 'FONT' || (el.tagName === 'SPAN' && el.attributes.length <= 1)) {
          const parent = el.parentNode;
          while (el.firstChild) parent?.insertBefore(el.firstChild, el);
          el.remove();
        } else {
          el.style.color = '';
          el.removeAttribute('color');
        }
        stripped++;
      }
    });
    // 2) Any element with red BACKGROUND (highlight)
    doc.body.querySelectorAll<HTMLElement>('[style*="background"]').forEach((el) => {
      const bg = el.style.backgroundColor || el.style.background || '';
      if (isRed(bg)) {
        el.style.backgroundColor = '';
        el.style.background = '';
        stripped++;
      }
    });
    // 3) <mark> tags (tiptap highlight)
    doc.body.querySelectorAll<HTMLElement>('mark').forEach((el) => {
      const bg = el.style.backgroundColor || el.getAttribute('data-color') || '';
      if (isRed(bg)) {
        const parent = el.parentNode;
        while (el.firstChild) parent?.insertBefore(el.firstChild, el);
        el.remove();
        stripped++;
      }
    });
    toast.success(stripped ? `Cleared ${stripped} red highlight${stripped === 1 ? '' : 's'}` : 'No red highlights found');
  }, []);

  const handleSendAuthorCorrections = useCallback(async () => {
    if (correctionsSentRef.current) return;
    correctionsSentRef.current = true;
    setApproving(true);
    const tid = toast.loading('Sending corrections to admin…');
    try {
      const content = getContent();
      const response = await supabase.functions.invoke('submit-galley-response', {
        body: { articleId, action: 'corrections', content },
      });
      if (response.error) throw new Error(response.error.message);
      if ((response.data as any)?.error) throw new Error((response.data as any).error);
      setCorrectionsSent(true);
      toast.success(
        (response.data as any)?.alreadySubmitted ? 'Corrections were already sent' : 'Corrections sent to admin',
        { id: tid }
      );
      queryClient.invalidateQueries({ queryKey: ['my-articles'] });
      onClose();
    } catch (err: any) {
      correctionsSentRef.current = false;
      toast.error('Failed: ' + (err?.message || 'Unknown error'), { id: tid });
    } finally {
      setApproving(false);
    }
  }, [getContent, articleId, queryClient, onClose]);

  // Build the canonical page range string (e.g. "12-18" or "12").
  // If the admin has already saved a page range, that saved value is FINAL and
  // is returned as-is so approving/sending never re-numbers the article.
  // The start page is final once saved; the end page always comes from the
  // real PDF pagination so the range matches the PDF / Preview A4 pages.
  const computedPageRange = useCallback(() => {
    if (savedPageRange && !pagesMeasured) return savedPageRange;
    const start = Math.max(1, startPage || 1);
    const end = start + Math.max(1, pageCount) - 1;
    return end > start ? `${start}-${end}` : `${start}`;
  }, [savedPageRange, startPage, pageCount, pagesMeasured]);

  const handleSave = async () => {
    if (saving || approving || sending) return;
    setSaving(true);
    try {
      const content = getContent();
      const range = computedPageRange();
      await saveFormattedArticle(articleId, {
        formatted_content: content, page_number: range, issue: currentIssue,
      });
      setSavedPageRange(range);
      toast.success(`Saved (pages ${range})`);
      queryClient.invalidateQueries({ queryKey: ['admin-formatting-articles'] });
    } catch (err: any) {
      toast.error('Failed to save: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  /** Approve and prepare the publication PDF. Sending an author proof is optional. */
  const handleApproveFinalVersion = async () => {
    if (saving || approving || sending) return;
    setApproving(true);
    const tid = toast.loading('Preparing final publication version…');
    try {
      const content = getContent();
      const pageRange = computedPageRange();
      await approveFinalVersion(articleId, content, pageRange, currentIssue);
      setSavedPageRange(pageRange);
      setFormattingApproved(true);
      toast.success(`Final version ready (pages ${pageRange}). You can now Publish to WWJMRD; sending a galley proof is optional.`, { id: tid });
      queryClient.invalidateQueries({ queryKey: ['admin-formatting-articles'] });
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail'] });
      queryClient.invalidateQueries({ queryKey: ['publish-queue'] });
    } catch (err: any) {
      toast.error('Approve failed: ' + (err?.message || 'Unknown error'), { id: tid });
    } finally {
      setApproving(false);
    }
  };

  /** Step 2 — build the PDF and send the galley proof to the author. */
  const handleSendGalleyProof = async () => {
    if (saving || approving || sending) return;
    setSending(true);
    const tid = toast.loading('Building galley proof PDF…');
    try {
      const content = getContent();
      const pageRange = computedPageRange();

      // Persist the exact content/page range being sent (no re-numbering).
      await saveFormattedArticle(articleId, {
        formatted_content: content, page_number: pageRange, issue: currentIssue,
      });
      setSavedPageRange(pageRange);

      // 2. Generate PDF using the saved starting page number
      const pdfBlob = await buildFormattedPdfBlob(content, {
        startPage,
        showFirstPageNumber: true,
        onProgress: (completed, total) => {
          toast.loading(`Building galley proof PDF… page ${completed} of ${total}`, { id: tid });
        },
      });

      // 3. Ask the backend for a secure one-time upload target, then upload PDF.
      const prepared = await supabase.functions.invoke('send-galley-proof', {
        body: { action: 'prepare-upload', articleId },
      });
      if (prepared.error) throw await resolveEdgeFunctionError(prepared.error, 'Could not prepare galley proof upload');
      if ((prepared.data as any)?.error) throw new Error((prepared.data as any).error);
      const pdfPath = (prepared.data as any).path as string;
      const upload = await supabase.storage
        .from('formatted-articles')
        .uploadToSignedUrl(pdfPath, (prepared.data as any).token, pdfBlob, { contentType: 'application/pdf' });
      if (upload.error) throw upload.error;

      // 4. Fetch article (for type, author, ref) and decide deadline
      const { data: article } = await supabase
        .from('articles')
        .select('*, profiles:author_id (full_name, email)')
        .eq('id', articleId)
        .single();
      if (!article) throw new Error('Article not found after save');

      // 5. Persist galley proof state, create notification, and send email server-side.
      const sendResponse = await supabase.functions.invoke('send-galley-proof', {
        body: {
          action: 'send',
          articleId,
          pdfPath,
          publicationYear: (article as any).publication_year || '',
          pubVolume: (article as any).volume || '',
          pubIssue: (article as any).issue || '',
          pubPageRange: pageRange,
        },
      });
      if (sendResponse.error) throw await resolveEdgeFunctionError(sendResponse.error, 'Could not send galley proof');
      if ((sendResponse.data as any)?.error) throw new Error((sendResponse.data as any).error);

      toast.success('Galley proof generated, uploaded & sent to author!', { id: tid });
      queryClient.invalidateQueries({ queryKey: ['admin-formatting-articles'] });
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail'] });
      queryClient.invalidateQueries({ queryKey: ['admin-galley-proofs'] });
      onClose();
    } catch (err: any) {
      console.error('Send galley proof failed:', err);
      toast.error('Failed to send galley proof: ' + (err.message || 'Unknown error'), { id: tid });
    } finally {
      setSending(false);
    }
  };

  // Open A4 preview — use the SAME pagination pipeline as PDF/Word exports
  // so editor preview, PDF, and Word stay perfectly in sync.
  const openPaginatedPreview = useCallback(async () => {
    setShowPreview(true);
    setPreviewBuilding(true);
    try {
      const html = getContent();
      const paged = await buildPagedFormattedArticleHtml(html, { startPage, showFirstPageNumber: true });
      setPreviewHtml(paged);
    } catch (e: any) {
      console.error(e);
      toast.error('Preview failed: ' + (e?.message || 'unknown error'));
    } finally {
      setPreviewBuilding(false);
    }
  }, [getContent, startPage]);

  // Live-rebuild the preview whenever the admin changes the starting page
  // number while the preview dialog is already open, so HTML editor + Preview
  // A4 always show the same numbers.
  useEffect(() => {
    if (!showPreview) return;
    let cancelled = false;
    (async () => {
      try {
        const paged = await buildPagedFormattedArticleHtml(getContent(), { startPage, showFirstPageNumber: true });
        if (!cancelled) setPreviewHtml(paged);
      } catch {/* ignore */}
    })();
    return () => { cancelled = true; };
  }, [startPage, showPreview, getContent]);

  const handleDownloadPdf = useCallback(async () => {
    try {
      toast.info('Building PDF…');
      await downloadFormattedAsPdf(getContent(), `formatted-${referenceNumber || 'article'}`, { startPage, showFirstPageNumber: true });
      toast.success('PDF ready');
    } catch (e: any) {
      toast.error('PDF export failed: ' + (e?.message || 'unknown error'));
    }
  }, [getContent, referenceNumber, startPage]);

  const handleDownloadDocx = useCallback(async () => {
    try {
      toast.info('Building Word file…');
      await downloadFormattedAsDocx(getContent(), `formatted-${referenceNumber || 'article'}`, { startPage, showFirstPageNumber: true });
      toast.success('Word file ready');
    } catch (e: any) {
      toast.error('Word export failed: ' + (e?.message || 'unknown error'));
    }
  }, [getContent, referenceNumber, startPage]);


  const ToolbarBtn = ({ cmd, value, icon: Icon, title }: { cmd: string; value?: string; icon: any; title: string }) => (
    <Button
      type="button" variant="ghost" size="sm"
      className="h-7 w-7 p-0 text-black/70 hover:text-black hover:bg-black/5"
      onClick={() => execCmd(cmd, value)}
      title={title}
    >
      <Icon className="w-3.5 h-3.5" />
    </Button>
  );

  return (
    <>
      <div ref={editorShellRef} className={isFullscreen ? 'h-screen overflow-auto bg-background' : ''}>
      <GlassCard className={isFullscreen ? 'm-0 min-h-screen rounded-none overflow-auto' : 'mt-4'}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="font-semibold text-lg">Edit Formatted Article</h3>
            <p className="text-sm text-muted-foreground">{referenceNumber} — {articleTitle}</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit full screen' : 'Edit in full screen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4 mr-2" /> : <Maximize2 className="w-4 h-4 mr-2" />}
              {isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
            </Button>
            {/* Column setting */}
            <div className="flex items-center gap-1.5">
              <Label className="text-xs text-muted-foreground">Columns:</Label>
              <Select value={String(columns)} onValueChange={(v) => setColumns(Number(v) as 1 | 2 | 3)}>
                <SelectTrigger className="h-7 w-[65px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 Col</SelectItem>
                  <SelectItem value="2">2 Col</SelectItem>
                  <SelectItem value="3">3 Col</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Line spacing — applies to the SELECTED text only */}
            <div className="flex items-center gap-1.5">
              <Label className="text-xs text-muted-foreground flex items-center gap-1">
                <MoveVertical className="w-3 h-3" /> Line:
              </Label>
              <Select
                value={lineHeight}
                onValueChange={(v) => { setLineHeight(v); applyBlockStyleToSelection({ 'line-height': v }); }}
              >
                <SelectTrigger className="h-7 w-[70px] text-xs" title="Line spacing for the selected text"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['1.0', '1.15', '1.3', '1.5', '1.6', '1.8', '2.0', '2.5'].map(v => (
                    <SelectItem key={v} value={v}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Paragraph spacing — applies to the SELECTED text only */}
            <div className="flex items-center gap-1.5">
              <Label className="text-xs text-muted-foreground">¶ Gap:</Label>
              <Select
                value={paraSpacing}
                onValueChange={(v) => {
                  setParaSpacing(v);
                  applyBlockStyleToSelection({ 'margin-top': `${v}px`, 'margin-bottom': `${v}px` });
                }}
              >
                <SelectTrigger className="h-7 w-[70px] text-xs" title="Space before/after the selected paragraphs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['0', '2', '4', '6', '8', '12', '16'].map(v => (
                    <SelectItem key={v} value={v}>{v}px</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>


            {/* Page number start — auto-continues from last published article; admin can override */}
            <div className="flex items-center gap-1.5">
              <Label className="text-xs text-muted-foreground flex items-center gap-1">
                <Hash className="w-3 h-3" /> Page #:
              </Label>
              <input
                type="number"
                min={1}
                value={startPage}
                onChange={(e) => {
                  setAutoFilledStart(true); // treat any manual edit as an override
                  setSavedPageRange(null); // manual edit → recompute until saved again
                  setStartPage(Math.max(1, Number(e.target.value) || 1));
                }}
                className="h-7 w-[55px] text-xs rounded border border-input bg-background px-2"
                title="Starting page number (auto-continues from last published article)"
              />
              <span className="text-[10px] text-muted-foreground whitespace-nowrap" title="Computed page range">
                → {computedPageRange()}
              </span>
            </div>

            {/* Image controls (only enabled when an image is selected) */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5 gap-1" title="Image">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span className="text-[10px]">Image</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs">
                  {selectedImg ? 'Resize selected image' : 'Click an image to select'}
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => resizeSelectedImage(25)}>Width 25%</DropdownMenuItem>
                <DropdownMenuItem onClick={() => resizeSelectedImage(50)}>Width 50%</DropdownMenuItem>
                <DropdownMenuItem onClick={() => resizeSelectedImage(75)}>Width 75%</DropdownMenuItem>
                <DropdownMenuItem onClick={() => resizeSelectedImage(100)}>Width 100%</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs">Crop (aspect ratio)</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => cropSelectedImage('1 / 1')}><Crop className="w-4 h-4 mr-2" /> Square 1:1</DropdownMenuItem>
                <DropdownMenuItem onClick={() => cropSelectedImage('4 / 3')}><Crop className="w-4 h-4 mr-2" /> 4:3</DropdownMenuItem>
                <DropdownMenuItem onClick={() => cropSelectedImage('16 / 9')}><Crop className="w-4 h-4 mr-2" /> 16:9</DropdownMenuItem>
                <DropdownMenuItem onClick={() => cropSelectedImage('3 / 4')}><Crop className="w-4 h-4 mr-2" /> 3:4 portrait</DropdownMenuItem>
                <DropdownMenuItem onClick={() => cropSelectedImage('none')}>Remove crop</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={removeSelectedImage} className="text-red-600">
                  <Trash2 className="w-4 h-4 mr-2" /> Delete image
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="ghost" size="sm" onClick={openPaginatedPreview}>
              <Eye className="w-4 h-4 mr-1" /> Preview A4
            </Button>
            <Button variant="ghost" size="icon" onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* A4 page with embedded toolbar */}
        <style>{`
          @media (max-width: 900px) {
            .ww-a4-scroll { padding: 8px !important; }
            .ww-a4-shell { transform: scale(var(--ww-scale, 0.46)); transform-origin: top left; width: 210mm !important; max-width: none !important; margin-left: 0 !important; }
          }
          @media (max-width: 640px) { .ww-a4-shell { --ww-scale: 0.42; } }
          @media (max-width: 420px) { .ww-a4-shell { --ww-scale: 0.34; } }
        `}</style>
        <div className="overflow-auto rounded-lg" style={{ maxHeight: isFullscreen ? 'calc(100vh - 190px)' : '78vh', background: '#e5e7eb', padding: '24px' }}>
          <div
            className="mx-auto shadow-lg rounded ww-a4-shell"
            style={{
              width: '210mm',
              maxWidth: '100%',
              minHeight: '297mm',
              background: '#ffffff',
            }}
          >
            {/* Toolbar */}
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 p-1.5 bg-[#f3f4f6] border-b border-[#d1d5db] rounded-t">
              <Select defaultValue="Times New Roman" onValueChange={(v) => execCmd('fontName', v)}>
                <SelectTrigger className="h-7 w-[130px] text-xs bg-white border-[#d1d5db] text-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['Times New Roman', 'Arial', 'Georgia', 'Verdana', 'Courier New'].map(f => (
                    <SelectItem key={f} value={f} style={{ fontFamily: f }}>{f}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* Font size in real points — pick or type manually, applied to the selection only */}
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-black/60 whitespace-nowrap">Font Size (pt):</span>
                <input
                  type="number"
                  min={5}
                  max={72}
                  step={0.5}
                  value={fontPt}
                  onChange={(e) => setFontPt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const pt = parseFloat(fontPt);
                      if (pt > 0) applyInlineStyleToSelection({ 'font-size': `${pt}pt` });
                    }
                  }}
                  className="h-7 w-[58px] text-xs rounded border border-[#d1d5db] bg-white text-black px-2"
                  title="Type a point size and press Enter (or click Apply) to change the selected text"
                />
                <Select
                  value=""
                  onValueChange={(v) => { setFontPt(v); applyInlineStyleToSelection({ 'font-size': `${v}pt` }); }}
                >
                  <SelectTrigger className="h-7 w-[52px] text-xs bg-white border-[#d1d5db] text-black">
                    <SelectValue placeholder="pt" />
                  </SelectTrigger>
                  <SelectContent>
                    {FONT_SIZES.map(s => <SelectItem key={s} value={s}>{s} pt</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-[10px] text-black/70 hover:text-black hover:bg-black/5"
                  onClick={() => {
                    const pt = parseFloat(fontPt);
                    if (pt > 0) applyInlineStyleToSelection({ 'font-size': `${pt}pt` });
                  }}
                  title="Apply this point size to the selected text"
                >
                  Apply
                </Button>
              </div>


              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              <ToolbarBtn cmd="bold" icon={Bold} title="Bold" />
              <ToolbarBtn cmd="italic" icon={Italic} title="Italic" />
              <ToolbarBtn cmd="underline" icon={Underline} title="Underline" />
              <ToolbarBtn cmd="strikeThrough" icon={Strikethrough} title="Strikethrough" />
              <ToolbarBtn cmd="subscript" icon={Subscript} title="Subscript" />
              <ToolbarBtn cmd="superscript" icon={Superscript} title="Superscript" />
              <Button
                type="button" variant="ghost" size="sm"
                className="h-7 px-1.5 gap-1 text-black/70 hover:text-black hover:bg-black/5"
                onClick={openEquationEditor}
                title="Insert or edit an equation"
              >
                <Sigma className="w-3.5 h-3.5" />
                <span className="text-[10px]">Equation</span>
              </Button>

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              <ToolbarBtn cmd="justifyLeft" icon={AlignLeft} title="Align Left" />
              <ToolbarBtn cmd="justifyCenter" icon={AlignCenter} title="Align Center" />
              <ToolbarBtn cmd="justifyRight" icon={AlignRight} title="Align Right" />
              <ToolbarBtn cmd="justifyFull" icon={AlignJustify} title="Justify" />

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              <ToolbarBtn cmd="insertUnorderedList" icon={List} title="Bullet List" />
              <ToolbarBtn cmd="insertOrderedList" icon={ListOrdered} title="Numbered List" />

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              {/* Table dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5 text-black/70 hover:text-black hover:bg-black/5 gap-1" title="Table">
                    <Table2 className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Table</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-52">
                  <DropdownMenuLabel className="text-xs">Insert Table</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => insertTable(3, 3)}><Grid3X3 className="w-4 h-4 mr-2" /> 3 × 3</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertTable(4, 4)}><Grid3X3 className="w-4 h-4 mr-2" /> 4 × 4</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertTable(5, 5)}><Grid3X3 className="w-4 h-4 mr-2" /> 5 × 5</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs">Table Actions</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => tableAction('add-row-above')}><Plus className="w-4 h-4 mr-2" /> Add Row Above</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('add-row-below')}><Plus className="w-4 h-4 mr-2" /> Add Row Below</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('add-col-left')}><Plus className="w-4 h-4 mr-2" /> Add Column Left</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('add-col-right')}><Plus className="w-4 h-4 mr-2" /> Add Column Right</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => tableAction('toggle-header-row')}><PaintBucket className="w-4 h-4 mr-2" /> Toggle Header Row</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => tableAction('delete-row')} className="text-red-600"><Minus className="w-4 h-4 mr-2" /> Delete Row</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('delete-col')} className="text-red-600"><Minus className="w-4 h-4 mr-2" /> Delete Column</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('delete-table')} className="text-red-600"><Trash2 className="w-4 h-4 mr-2" /> Delete Table</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs">Table Style</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => tableAction('style-')}>Default</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('style-table-bordered')}><PaintBucket className="w-4 h-4 mr-2" /> Bold Borders</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('style-table-minimal')}><PaintBucket className="w-4 h-4 mr-2" /> Minimal</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('style-table-striped')}><PaintBucket className="w-4 h-4 mr-2" /> Striped Rows</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => tableAction('style-table-colored')}><PaintBucket className="w-4 h-4 mr-2" /> Colored Header</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Layout dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5 text-black/70 hover:text-black hover:bg-black/5 gap-1" title="Layout">
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Layout</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuLabel className="text-xs">Column Layouts</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => insertLayout('two-col')}><Columns2 className="w-4 h-4 mr-2" /> Two Columns</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertLayout('three-col')}><Columns3 className="w-4 h-4 mr-2" /> Three Columns</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertLayout('sidebar-left')}><LayoutGrid className="w-4 h-4 mr-2" /> Sidebar Left</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertLayout('sidebar-right')}><LayoutGrid className="w-4 h-4 mr-2" /> Sidebar Right</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs">Insert Elements</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => insertHtmlAtCursor('<hr />')}><Minus className="w-4 h-4 mr-2" /> Horizontal Rule</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => insertHtmlAtCursor('<hr class="page-break" contenteditable="false" />')}><SeparatorHorizontal className="w-4 h-4 mr-2" /> Page Break</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              <Button
                type="button" variant="ghost" size="sm"
                className="h-7 px-1.5 text-black/70 hover:text-black hover:bg-black/5 gap-1"
                onClick={() => insertHtmlAtCursor('<hr class="page-break" contenteditable="false" />')}
                title="Insert Page Break"
              >
                <SeparatorHorizontal className="w-3.5 h-3.5" />
                <span className="text-[10px]">Break</span>
              </Button>

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />

              {/* Text colour palette */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="h-7 px-1.5 gap-1 text-black/70 hover:text-black hover:bg-black/5" title="Text colour">
                    <Palette className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Colour</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[236px] p-2">
                  <DropdownMenuLabel className="text-xs px-1 pb-1">Text colour</DropdownMenuLabel>
                  <div className="grid grid-cols-10 gap-1 px-1">
                    {TEXT_COLOR_PALETTE.map((c) => (
                      <button
                        key={`fg-${c}`}
                        type="button"
                        title={c}
                        onClick={() => applyColor(c)}
                        className="w-4 h-4 rounded-sm border border-black/15 hover:scale-125 transition-transform"
                        style={{ background: c }}
                      />
                    ))}
                  </div>

                  <DropdownMenuLabel className="text-xs px-1 pt-2 pb-1">Highlight</DropdownMenuLabel>
                  <div className="grid grid-cols-10 gap-1 px-1">
                    {HIGHLIGHT_PALETTE.map((c) => (
                      <button
                        key={`bg-${c}`}
                        type="button"
                        title={c}
                        onClick={() => applyHighlight(c)}
                        className="w-4 h-4 rounded-sm border border-black/15 hover:scale-125 transition-transform"
                        style={{ background: c }}
                      />
                    ))}
                    <button
                      type="button"
                      title="No highlight"
                      onClick={() => applyHighlight('transparent')}
                      className="w-4 h-4 rounded-sm border border-black/25 bg-white text-[8px] leading-none text-black/60"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="flex items-center gap-2 px-1 pt-3">
                    <span className="text-[10px] text-black/60">Custom</span>
                    <input
                      type="color"
                      className="h-6 w-10 cursor-pointer rounded border border-black/15 bg-transparent p-0"
                      onChange={(e) => applyColor(e.target.value)}
                      title="Pick any text colour"
                    />
                    <input
                      type="color"
                      className="h-6 w-10 cursor-pointer rounded border border-black/15 bg-transparent p-0"
                      onChange={(e) => applyHighlight(e.target.value)}
                      title="Pick any highlight colour"
                    />
                  </div>

                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={clearRedHighlights}>
                    <Eraser className="w-4 h-4 mr-2" /> Clear red highlights
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {mode === 'author' && (
                <>
                  <Button
                    type="button" variant="ghost" size="sm"
                    className="h-7 px-2 gap-1 text-[#dc2626] hover:text-[#b91c1c] hover:bg-red-50"
                    onClick={() => applyColor('#dc2626')}
                    title="Mark the selected text as your change (red)"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span className="text-[10px] font-semibold">Mark Red</span>
                  </Button>
                  <Button
                    type="button" variant="ghost" size="sm"
                    className="h-7 px-2 gap-1 text-black/60 hover:text-black hover:bg-black/5"
                    onClick={clearRedHighlights}
                    title="Clear all red marks"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span className="text-[10px]">Clear Red</span>
                  </Button>
                </>
              )}

              <div className="w-px h-5 bg-[#d1d5db] mx-1" />


              <ToolbarBtn cmd="undo" icon={Undo} title="Undo" />
              <ToolbarBtn cmd="redo" icon={Redo} title="Redo" />
            </div>


            {/* Content area */}
            <div style={{ padding: '15mm' }}>
              <iframe
                ref={iframeRef}
                className="w-full border-0"
                style={{ minHeight: '260mm', height: '100%', display: 'block' }}
                title="Article Editor"
              />
            </div>
          </div>
        </div>

        {mode === 'author' && (
          <div className="mt-3 p-3 rounded-md border border-red-500/40 bg-red-500/10 text-sm text-red-700 dark:text-red-300">
            <strong>📝 Make changes as needed.</strong> Please <span className="font-semibold">highlight every edit using the <span style={{ color: '#dc2626' }}>red text colour</span></span> (use the “Colour” button in the toolbar) so the admin can spot your corrections quickly. When you’re done, click <em>Send Corrections to Admin</em>.
          </div>
        )}

        <div className="flex items-center justify-end gap-3 mt-4 flex-wrap">
          <Button variant="outline" onClick={openPaginatedPreview}>
            <Eye className="w-4 h-4 mr-2" /> Preview A4 Pages
          </Button>
          <DownloadButton onDownload={() => Promise.resolve(handleDownloadPdf())}>
            Download PDF
          </DownloadButton>
          {mode === 'admin' && (
            <DownloadButton onDownload={() => Promise.resolve(handleDownloadDocx())}>
              Download Word
            </DownloadButton>
          )}
          {mode === 'admin' && (
            <Button variant="outline" onClick={() => setShowAuthorDetails(true)} title="Update author names, affiliations and ORCID iDs without re-formatting the article">
              <Users className="w-4 h-4 mr-2" /> Update Author Details
            </Button>
          )}



          {mode === 'admin' && (
            <>
              <Button variant="outline" onClick={handleSave} disabled={saving || approving || sending}>
                {saving ? <span><GlassSpinner size="sm" className="mr-2" /></span> : <Save className="w-4 h-4 mr-2" />}
                Save Draft
              </Button>
              <Button
                variant={formattingApproved ? 'outline' : 'default'}
                onClick={handleApproveFinalVersion}
                disabled={saving || approving || sending}
              >
                {approving ? <GlassSpinner size="sm" className="mr-2" /> : <CheckCircle className="w-4 h-4 mr-2" />}
                {formattingApproved ? 'Re-approve Final Version' : 'Approve Final Version'}
              </Button>
              <Button
                onClick={handleSendGalleyProof}
                disabled={sending || approving || !formattingApproved}
                title={formattingApproved ? 'Send galley proof to author' : 'Approve the final version first'}
              >
                {sending ? <GlassSpinner size="sm" className="mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                Send Galley Proof
              </Button>
            </>
          )}
          {mode === 'author' && (
            <Button onClick={handleSendAuthorCorrections} disabled={approving || correctionsSent} className="gradient-primary">
              {approving ? <GlassSpinner size="sm" className="mr-2" /> : <Send className="w-4 h-4 mr-2" />}
              {correctionsSent ? 'Corrections Sent' : 'Send Corrections to Admin'}
            </Button>
          )}
        </div>
      </GlassCard>
      </div>

      {mode === 'admin' && (
        <UpdateAuthorDetailsDialog
          open={showAuthorDetails}
          onOpenChange={setShowAuthorDetails}
          articleId={articleId}
          onApply={applyAuthorDetails}
        />
      )}

      {/* Paginated A4 Preview Dialog */}

      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-5xl max-h-[95vh] p-0 overflow-hidden">
          <DialogHeader className="px-4 pt-4 pb-2">
            <DialogTitle>A4 Page Preview — {referenceNumber}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto" style={{ height: '85vh', background: '#525659' }}>
            {previewBuilding ? (
              <div className="flex items-center justify-center h-full text-white/80">
                <GlassSpinner size="lg" className="mr-3" /> Building preview…
              </div>
            ) : (
              <iframe srcDoc={previewHtml} className="w-full h-full border-0" title="A4 Preview" style={{ minHeight: '85vh' }} />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showEquationEditor} onOpenChange={setShowEquationEditor}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingEquationRef.current ? 'Edit Equation' : 'Insert Equation'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="equation-source">Equation</Label>
            <input
              id="equation-source"
              value={equationSource}
              onChange={(event) => setEquationSource(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); applyEquation(); } }}
              className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm"
              placeholder="Example: E = mc^2 or \\frac{a}{b}"
              autoFocus
            />
            <div className="rounded-md border border-border bg-muted/40 p-3 text-center text-lg" dangerouslySetInnerHTML={{ __html: renderEquation(equationSource) }} />
            <p className="text-xs text-muted-foreground">Use ^ for powers, _ for subscripts, \\frac{'{a}{b}'}, \\sqrt{'{x}'}, and names such as \\alpha or \\sum.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowEquationEditor(false)}>Cancel</Button>
              <Button type="button" onClick={applyEquation}>{editingEquationRef.current ? 'Update Equation' : 'Insert Equation'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function buildGalleyProofAuthorEmail(article: any, authorProfile: any): string {
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
  const esc = (s: string) => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background-color:#0d1528;">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#0d1528"><tr><td align="center" style="padding:40px 16px;">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
<tr><td align="center" style="padding-bottom:32px;"><img src="https://myjbbbytbzzzsaaiohrz.supabase.co/storage/v1/object/public/email-assets/logo.png?v=1" alt="WWJMRD" width="200" style="display:block;max-width:200px;height:auto;" /></td></tr>
<tr><td bgcolor="#151d35" style="background-color:#151d35;border-radius:12px;padding:32px 28px;border:1px solid rgba(255,255,255,0.08);">
<h1 style="font-family:${font};font-size:24px;color:#ffffff;text-align:center;margin:0 0 24px;">Galley Proof Ready for Review 📄</h1>
<p style="font-family:${font};font-size:16px;color:#d1d5db;line-height:26px;">Hi ${esc(authorProfile.full_name || 'Author')},</p>
<p style="font-family:${font};font-size:16px;color:#d1d5db;line-height:26px;">Your article has been formatted and the galley proof has been approved by our editorial team. Please review it carefully.</p>
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#1a2340" style="background-color:#1a2340;border-radius:8px;margin:20px 0;"><tr><td style="padding:20px;">
<p style="font-family:${font};font-size:16px;font-weight:600;color:#ffffff;margin:0 0 12px;">Article Details:</p>
<table width="100%">
<tr><td style="font-family:${font};font-size:14px;color:#9ca3af;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.06);">Reference</td><td align="right" style="font-family:${font};font-size:14px;color:#ffffff;font-weight:500;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.06);">${esc(article.reference_number)}</td></tr>
<tr><td style="font-family:${font};font-size:14px;color:#9ca3af;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.06);">Title</td><td align="right" style="font-family:${font};font-size:14px;color:#ffffff;font-weight:500;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.06);">${esc(article.title)}</td></tr>
<tr><td style="font-family:${font};font-size:14px;color:#9ca3af;padding:10px 0;">Status</td><td align="right" style="font-family:${font};font-size:14px;color:#10b981;font-weight:600;padding:10px 0;">Galley Proof Approved</td></tr>
</table></td></tr></table>
<table width="100%" style="margin:28px 0;"><tr><td align="center"><a href="https://wwjmrdai.online/author/articles" style="display:inline-block;background-color:#00d4ff;color:#0d1528;font-family:${font};font-size:16px;font-weight:600;text-decoration:none;padding:14px 32px;border-radius:8px;">Review Galley Proof</a></td></tr></table>
<p style="font-family:${font};font-size:14px;color:#9ca3af;">If you have any questions, contact us at support@wwjmrd.com</p>
</td></tr>
<tr><td align="center" style="padding-top:24px;"><p style="font-family:${font};font-size:12px;color:#6b7280;margin:0;">&copy; ${new Date().getFullYear()} WWJMRD. All rights reserved.</p></td></tr>
</table></td></tr></table></body></html>`;
}
