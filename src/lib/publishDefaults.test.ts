import { describe, expect, it } from 'vitest';
import { carryForwardPageRange, isValidPageRange, publishDefaults, slugifyTitle } from './publishDefaults';

const now = new Date('2026-12-26T12:00:00Z');
const pub = (id: string, pages: string, at: string, issue = '12') => ({
  id, page_number: pages, issue, volume: '12', publication_year: '2026', published_to_wwjmrd_at: at, wwjmrd_article_id: Number(id),
});

describe('page number carry-forward', () => {
  it('continues after the last published article of the month (5-10 → 11-…)', () => {
    const r = carryForwardPageRange(
      { id: 'new', issue: '12', publication_year: '2026', page_count: 5 },
      [pub('1', '1-4', '2026-12-02T00:00:00Z'), pub('2', '5-10', '2026-12-10T00:00:00Z')], now,
    );
    expect(r.suggested).toBe('11-15');
    expect(r.last?.id).toBe('2');
  });

  it('keeps the length of the saved range when it moves', () => {
    const r = carryForwardPageRange(
      { id: 'new', issue: '12', publication_year: '2026', page_number: '216-221', page_count: 13 },
      [pub('2', '5-10', '2026-12-10T00:00:00Z')], now,
    );
    expect(r.suggested).toBe('11-16');
  });

  it('starts at 1 when the month changes', () => {
    const r = carryForwardPageRange(
      { id: 'new', issue: '1', publication_year: '2027', page_count: 3 },
      [pub('2', '115-120', '2026-12-24T00:00:00Z')], now,
    );
    expect(r.suggested).toBe('1-3');
    expect(r.last).toBeNull();
  });

  it('accepts only real ranges', () => {
    expect(isValidPageRange('11-15')).toBe(true);
    expect(isValidPageRange('7')).toBe(true);
    expect(isValidPageRange('15-11')).toBe(false);
    expect(isValidPageRange('abc')).toBe(false);
  });
});

describe('publish popup defaults', () => {
  it('fills volume, issue, year, pages and the abstract page link from the article', () => {
    expect(publishDefaults({
      title: "Arundhati Roy's The Shape of the Beast: A Signal", volume: '12', issue: '12', publication_year: '2026',
      page_number: '75-78', wwjmrd_article_id: 2682,
    }, now)).toEqual({
      volume: '12', issue: '12', year: '2026', pageNumber: '75-78',
      publishedLink: 'https://wwjmrd.com/archive/2026/12/2682/arundhati-roys-the-shape-of-the-beast-a-signal',
    });
  });

  it('falls back to the current month and year and leaves the link empty before publishing', () => {
    expect(publishDefaults({ title: 'T' }, now)).toEqual({ volume: '12', issue: '12', year: '2026', pageNumber: '', publishedLink: '' });
    expect(slugifyTitle('Semiconductor-Based RF  Power')).toBe('semiconductor-based-rf-power');
  });
});
