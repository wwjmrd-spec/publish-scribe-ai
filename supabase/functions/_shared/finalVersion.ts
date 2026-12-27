type FinalVersion = {
  formatting_status?: string | null;
  formatting_approved_at?: string | null;
  author_revision_submitted_at?: string | null;
  formatted_content?: string | null;
  author_revision_html?: string | null;
};

/** A later author correction remains visible until an admin approves it again. */
export function hasCurrentFinalApproval(article: FinalVersion): boolean {
  if (article.formatting_status !== 'approved') return false;
  if (!article.author_revision_submitted_at) return true;
  return !!article.formatting_approved_at &&
    Date.parse(article.formatting_approved_at) >= Date.parse(article.author_revision_submitted_at);
}

export function publicationContent(article: FinalVersion): string {
  return (hasCurrentFinalApproval(article) ? article.formatted_content
    : article.author_revision_html || article.formatted_content) || '';
}