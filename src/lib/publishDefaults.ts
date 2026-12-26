// Helpers for the publish dialogs: page-number carry-forward and pre-filled
// publication details (volume, issue, year, pages, abstract-page link).
import { publicationMonthKey } from '../../supabase/functions/publish-to-wwjmrd/wwjmrdPayload';

export interface PageRangeRow {
  id: string;
  issue?: string | null;
  volume?: string | null;
  publication_year?: string | null;
  published_to_wwjmrd_at?: string | null;
  wwjmrd_article_id?: number | null;
  page_number?: string | null;
  reference_number?: string | null;
}

/** First and last page of a range such as "5-10" or "7". */
export function parsePageRange(range: unknown): { start: number; end: number } | null {
  const nums = String(range ?? '').match(/\d+/g);
  if (!nums?.length) return null;
  const start = parseInt(nums[0], 10);
  const end = parseInt(nums[nums.length - 1], 10);
  if (!(start >= 1) || !(end >= start)) return null;
  return { start, end };
}

export const isValidPageRange = (range: string) =>
  /^\s*\d+\s*(-\s*\d+\s*)?$/.test(range) && parsePageRange(range) !== null;

export const formatPageRange = (start: number, pages: number) => {
  const end = start + Math.max(1, pages) - 1;
  return end > start ? `${start}-${end}` : `${start}`;
};

export interface CarryForward {
  /** Suggested range for the article being published. */
  suggested: string;
  /** The last article published in the same month, if any. */
  last: PageRangeRow | null;
  /** Number of pages the suggestion is based on. */
  pages: number;
  monthKey: string | null;
}

/**
 * Carry the page number forward from the last article published in the same
 * publication month: 5-10 is followed by 11-…; a new month starts again at 1.
 * The article keeps its own number of pages (saved range length, else page count).
 */
export function carryForwardPageRange(
  article: PageRangeRow & { page_count?: number | null },
  published: PageRangeRow[],
  now: Date = new Date(),
): CarryForward {
  const own = parsePageRange(article.page_number);
  const pages = own ? own.end - own.start + 1 : Math.max(1, Number(article.page_count) || 1);
  const monthKey = publicationMonthKey({
    ...article,
    published_to_wwjmrd_at: article.published_to_wwjmrd_at || now.toISOString(),
  } as any);
  const time = (r: PageRangeRow) => (r.published_to_wwjmrd_at ? new Date(r.published_to_wwjmrd_at).getTime() : 0);
  const sameMonth = published
    .filter((r) => r.id !== article.id && parsePageRange(r.page_number) && monthKey && publicationMonthKey(r as any) === monthKey)
    .sort((a, b) => time(a) - time(b) || Number(a.wwjmrd_article_id ?? 0) - Number(b.wwjmrd_article_id ?? 0));
  const last = sameMonth.length ? sameMonth[sameMonth.length - 1] : null;
  const start = last ? parsePageRange(last.page_number)!.end + 1 : 1;
  return { suggested: formatPageRange(start, pages), last, pages, monthKey };
}

/** URL slug used by wwjmrd.com abstract pages. */
export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface PublishDetailsSource {
  title?: string | null;
  volume?: string | null;
  issue?: string | null;
  publication_year?: string | null;
  page_number?: string | null;
  published_link?: string | null;
  wwjmrd_article_id?: number | null;
}

/** Abstract page of an article already sent to wwjmrd.com; empty when unknown. */
export function abstractPageLink(a: PublishDetailsSource, year: string, issue: string): string {
  if (a.published_link?.trim()) return a.published_link.trim();
  const id = Number(a.wwjmrd_article_id);
  const slug = slugifyTitle(a.title || '');
  if (!(id > 0) || !slug || !year || !issue) return '';
  return `https://wwjmrd.com/archive/${year}/${issue}/${id}/${slug}`;
}

/** Publication details to pre-fill the Publish popup with. */
export function publishDefaults(a: PublishDetailsSource, now: Date = new Date()) {
  const year = String(a.publication_year || '').trim() || String(now.getFullYear());
  const issue = String(a.issue || '').trim() || String(now.getMonth() + 1);
  const volume = String(a.volume || '').trim() || String(Math.max(1, Number(year) - 2014));
  return {
    volume,
    issue,
    year,
    pageNumber: String(a.page_number || '').trim(),
    publishedLink: abstractPageLink(a, year, issue),
  };
}
