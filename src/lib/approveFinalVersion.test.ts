import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ pdf: vi.fn(), invoke: vi.fn(), upload: vi.fn(), save: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  functions: { invoke: mocks.invoke }, storage: { from: () => ({ uploadToSignedUrl: mocks.upload }) },
} }));
vi.mock('./exportFormattedArticle', () => ({ buildFormattedPdfBlob: mocks.pdf }));
vi.mock('./saveFormattedArticle', () => ({ saveFormattedArticle: mocks.save }));
import { approveFinalVersion } from './approveFinalVersion';

describe('final publication approval', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pdf.mockResolvedValue(new Blob(['%PDF-1.7'], { type: 'application/pdf' }));
    mocks.invoke.mockResolvedValue({ data: { path: 'galley-proofs/article/final.pdf', token: 'test-token' } });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.save.mockResolvedValue(undefined);
  });
  it('saves current edits and their PDF in one approval without sending a galley proof', async () => {
    await approveFinalVersion('article', '<p>Latest final edits</p>', '216-218', '12');
    expect(mocks.pdf).toHaveBeenCalledWith('<p>Latest final edits</p>', { startPage: 216, showFirstPageNumber: true });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith('send-galley-proof', { body: { action: 'prepare-upload', articleId: 'article' } });
    expect(mocks.save).toHaveBeenCalledWith('article', expect.objectContaining({
      formatted_content: '<p>Latest final edits</p>', formatting_status: 'approved',
      formatted_document_url: 'galley-proofs/article/final.pdf', page_number: '216-218', issue: '12',
    }));
    expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(mocks.save.mock.invocationCallOrder[0]);
    const patch = mocks.save.mock.calls[0][1];
    expect(patch).not.toHaveProperty('galley_proof_consent');
    expect(patch).not.toHaveProperty('author_revision_html');
  });
  it('does not mark the version ready when the PDF upload fails', async () => {
    mocks.upload.mockResolvedValue({ error: new Error('Upload failed') });
    await expect(approveFinalVersion('article', '<p>Edits</p>', '1', '12')).rejects.toThrow('Upload failed');
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('does not report success when approval cannot be saved', async () => {
    mocks.save.mockRejectedValue(new Error('Save not confirmed'));
    await expect(approveFinalVersion('article', '<p>Edits</p>', '1', '12')).rejects.toThrow('Save not confirmed');
  });
});