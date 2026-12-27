import { describe, expect, it } from 'vitest';
import { publicationContent, hasCurrentFinalApproval } from '../../supabase/functions/_shared/finalVersion';

describe('publication version selection', () => {
  const article = { formatting_status: 'approved', formatted_content: 'Admin final', author_revision_html: 'Author correction',
    formatting_approved_at: '2026-12-27T09:00:00Z', author_revision_submitted_at: '2026-12-27T08:00:00Z' };
  it('uses admin re-approval instead of an older correction', () => {
    expect(publicationContent(article)).toBe('Admin final');
    expect(hasCurrentFinalApproval(article)).toBe(true);
  });
  it('keeps a newly submitted correction accessible until re-approval', () => {
    const newer = { ...article, author_revision_submitted_at: '2026-12-27T10:00:00Z' };
    expect(publicationContent(newer)).toBe('Author correction');
    expect(hasCurrentFinalApproval(newer)).toBe(false);
  });
});