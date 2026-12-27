import { supabase } from '@/integrations/supabase/client';
import { buildFormattedPdfBlob } from './exportFormattedArticle';
import { saveFormattedArticle } from './saveFormattedArticle';
import { startPageFromRange } from './uploadFormattedPdf';
import { resolveEdgeFunctionError } from './edgeFunctionError';

/** Prepare the exact editor version for publication without sending an author proof. */
export async function approveFinalVersion(articleId: string, content: string, pageRange: string, issue: string) {
  if (!content.trim()) throw new Error('The final version cannot be empty.');
  const pdf = await buildFormattedPdfBlob(content, {
    startPage: startPageFromRange(pageRange), showFirstPageNumber: true,
  });
  const prepared = await supabase.functions.invoke('send-galley-proof', {
    body: { action: 'prepare-upload', articleId },
  });
  if (prepared.error) throw await resolveEdgeFunctionError(prepared.error, 'Could not prepare final PDF upload');
  if (prepared.data?.error) throw new Error(prepared.data.error);
  if (!prepared.data?.path || !prepared.data?.token) throw new Error('The final PDF upload was not prepared.');
  const path = prepared.data.path as string;
  const upload = await supabase.storage.from('formatted-articles').uploadToSignedUrl(
    path, prepared.data.token, pdf, { contentType: 'application/pdf' },
  );
  if (upload.error) throw upload.error;

  // Confirm approval only after the PDF upload succeeds; keep author revisions/history intact.
  await saveFormattedArticle(articleId, {
    formatted_content: content, formatted_document_url: path,
    formatting_status: 'approved', formatting_approved_at: new Date().toISOString(),
    page_number: pageRange, issue,
  });
}