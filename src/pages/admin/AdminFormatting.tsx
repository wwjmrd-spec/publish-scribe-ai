import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { GlassCard } from '@/components/layout/GlassCard';
import { Button } from '@/components/ui/button';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  FileText,
  Search,
  Wand2,
  Download,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Info,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Edit,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import { toast } from 'sonner';
import {
  Collapsible,
  CollapsibleContent,
} from '@/components/ui/collapsible';
import { ArticleContentEditor } from '@/components/admin/ArticleContentEditor';
import { publicationContent } from '../../../supabase/functions/_shared/finalVersion';
import { downloadFormattedAsPdf, downloadFormattedAsDocx } from '@/lib/exportFormattedArticle';
import { startPageFromRange } from '@/lib/uploadFormattedPdf';
import { SimplePager } from '@/components/ui/SimplePager';
import { queryTimeout } from '@/lib/queryTimeout';
import { resolveEdgeFunctionError } from '@/lib/edgeFunctionError';

const PAGE_SIZE = 10;

type FormattingStatus = 'pending' | 'formatting' | 'ready_for_review' | 'approved' | 'failed';

interface Suggestion {
  type: string;
  message: string;
  severity: 'info' | 'warning' | 'improvement';
}

export default function AdminFormatting() {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null);
  const [editingArticle, setEditingArticle] = useState<string | null>(null);
  const [articleContents, setArticleContents] = useState<Record<string, string>>({});
  const [contentLoadingId, setContentLoadingId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  React.useEffect(() => { setPage(1); }, [searchQuery]);
  const queryClient = useQueryClient();

  const { data: articles, isLoading } = useQuery({
    queryKey: ['admin-formatting-articles'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('articles')
        .select('id, reference_number, title, created_at, updated_at, formatting_status, formatting_suggestions, page_number, formatted_document_url, formatted_docx_url, profiles:author_id (full_name, email)')
        .order('created_at', { ascending: false })
        .abortSignal(queryTimeout());
      if (error) throw error;
      return data;
    },
  });

  const loadFormattedContent = async (articleId: string) => {
    setContentLoadingId(articleId);
    try {
      const { data, error } = await supabase
        .from('articles')
        .select('formatted_content, author_revision_html, formatting_status, formatting_approved_at, author_revision_submitted_at')
        .eq('id', articleId)
        .abortSignal(queryTimeout())
        .maybeSingle();
      if (error) throw error;
      const content = publicationContent(data || {});
      if (!content) throw new Error('No formatted article content found. Please run Format first.');
      setArticleContents(prev => ({ ...prev, [articleId]: content }));
      return content;
    } finally {
      setContentLoadingId(null);
    }
  };

  const formatMutation = useMutation({
    mutationFn: async ({ articleId, force }: { articleId: string; force: boolean }) => {
      const response = await supabase.functions.invoke('format-article', {
        body: { articleId, force },
      });
      if (response.error) throw await resolveEdgeFunctionError(response.error, 'Formatting could not start');
      if (response.data?.error) throw new Error(response.data.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-formatting-articles'] });
      toast.success('Article formatted! You can now edit and review it below.');
    },
    onError: (error) => {
      toast.error('Formatting failed: ' + error.message);
    },
  });

  const handleDownloadFormatted = async (
    article: any,
    fileType: 'formatted_document' | 'formatted_word' = 'formatted_document'
  ) => {
    const baseName = `formatted-${article.reference_number || 'article'}`;
    try {
      toast.info(fileType === 'formatted_word' ? 'Building Word file…' : 'Building PDF…');
      const html = await loadFormattedContent(article.id);
      const pageOpts = { startPage: startPageFromRange(article.page_number), showFirstPageNumber: true };
      if (fileType === 'formatted_word') {
        await downloadFormattedAsDocx(html, baseName, pageOpts);
      } else {
        await downloadFormattedAsPdf(html, baseName, pageOpts);
      }
      toast.success('Download ready');
    } catch (err: any) {
      console.error(err);
      toast.error('Failed to generate file: ' + (err?.message || 'unknown error'));
    }
  };

  const filteredArticles = articles?.filter(
    (a) =>
      a.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.reference_number.toLowerCase().includes(searchQuery.toLowerCase())
  );
  const pagedFormattingArticles = filteredArticles?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const getStatusBadge = (status: string | null) => {
    const s = (status || 'pending') as FormattingStatus;
    const config: Record<FormattingStatus, { icon: any; label: string; variant: string }> = {
      pending: { icon: Clock, label: 'Not Formatted', variant: 'secondary' },
      formatting: { icon: RefreshCw, label: 'Formatting...', variant: 'default' },
      ready_for_review: { icon: Edit, label: 'Ready to Edit & Review', variant: 'destructive' },
      approved: { icon: CheckCircle, label: 'Final Version Approved', variant: 'default' },
      failed: { icon: XCircle, label: 'Failed', variant: 'destructive' },
    };
    const c = config[s] || config.pending;
    const Icon = c.icon;
    return (
      <Badge variant={c.variant as any} className="flex items-center gap-1">
        <Icon className="w-3 h-3" />
        {c.label}
      </Badge>
    );
  };

  const getSuggestionIcon = (severity: string) => {
    switch (severity) {
      case 'warning':
        return <AlertTriangle className="w-4 h-4 text-destructive shrink-0" />;
      case 'improvement':
        return <Wand2 className="w-4 h-4 text-primary shrink-0" />;
      default:
        return <Info className="w-4 h-4 text-muted-foreground shrink-0" />;
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout type="admin">
        <div className="flex items-center justify-center h-64">
          <GlassSpinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout type="admin">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl gradient-primary flex items-center justify-center glow-purple shrink-0">
            <Wand2 className="w-5 h-5 sm:w-6 sm:h-6 text-primary-foreground" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">Article Formatting</h1>
            <p className="text-muted-foreground text-sm sm:text-base truncate">
              AI-powered formatting → Edit like Word → Approve Final Version → Publish to WWJMRD (galley proof optional)
            </p>
          </div>
        </div>
      </motion.div>

      {/* Search */}
      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search articles..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-10 glass-input"
        />
      </div>

      {/* Articles */}
      <div className="space-y-4">
        {pagedFormattingArticles?.map((article, index) => {
          const rawStatus = (article as any).formatting_status as FormattingStatus || 'pending';
          const stalled = rawStatus === 'formatting'
            && !!(article as any).updated_at
            && Date.now() - new Date((article as any).updated_at).getTime() > 10 * 60 * 1000;
          const status = (stalled ? 'failed' : rawStatus) as FormattingStatus;
          const suggestions: Suggestion[] = ((article as any).formatting_suggestions as Suggestion[]) || [];
          const formattedUrl = (article as any).formatted_document_url;
          const formattedDocxUrl = (article as any).formatted_docx_url;
          const formattedContent = articleContents[article.id] || null;
          const canOpenFormatted = status === 'ready_for_review' || status === 'approved' || !!formattedUrl || !!formattedDocxUrl;

          return (
            <motion.div
              key={article.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
            >
              <GlassCard>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Article Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-lg bg-[hsl(var(--glass-bg-strong))] flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold line-clamp-1">{article.title}</h3>
                        <p className="text-sm text-muted-foreground">
                          {article.reference_number} • {(article.profiles as any)?.full_name}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Status */}
                  <div className="flex items-center gap-2">{getStatusBadge(status)}</div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {status !== 'formatting' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => formatMutation.mutate({
                          articleId: article.id,
                          force: status === 'ready_for_review' || status === 'approved',
                        })}
                        disabled={formatMutation.isPending && formatMutation.variables?.articleId === article.id}
                      >
                        {formatMutation.isPending && formatMutation.variables?.articleId === article.id ? (
                          <>
                            <GlassSpinner size="sm" className="mr-2" />
                            Formatting...
                          </>
                        ) : status === 'pending' || status === 'failed' ? (
                          <>
                            <Wand2 className="w-4 h-4 mr-2" />
                            Format
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-4 h-4 mr-2" />
                            Re-format
                          </>
                        )}
                      </Button>
                    )}

                    {canOpenFormatted && (
                      <Button
                        variant={editingArticle === article.id ? 'default' : 'outline'}
                        size="sm"
                        onClick={async () => {
                          if (editingArticle === article.id) return setEditingArticle(null);
                          try {
                            await loadFormattedContent(article.id);
                            setEditingArticle(article.id);
                          } catch (err: any) {
                            toast.error(err.message || 'Could not load formatted article');
                          }
                        }}
                        disabled={contentLoadingId === article.id}
                      >
                        {contentLoadingId === article.id ? <GlassSpinner size="sm" className="mr-2" /> : <Edit className="w-4 h-4 mr-2" />}
                        {editingArticle === article.id ? 'Close Editor' : 'Edit Article'}
                      </Button>
                    )}

                    {canOpenFormatted && (
                      <DownloadButton
                        size="sm"
                        onDownload={() => handleDownloadFormatted(article, 'formatted_document')}
                      >
                        Download PDF
                      </DownloadButton>
                    )}

                    {canOpenFormatted && (
                      <DownloadButton
                        size="sm"
                        onDownload={() => handleDownloadFormatted(article, 'formatted_word')}
                      >
                        Download Word
                      </DownloadButton>
                    )}

                    {suggestions.length > 0 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() =>
                          setExpandedArticle(expandedArticle === article.id ? null : article.id)
                        }
                      >
                        {expandedArticle === article.id ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Editor Panel */}
                {editingArticle === article.id && formattedContent && (
                  <ArticleContentEditor
                    articleId={article.id}
                    initialContent={formattedContent}
                    articleTitle={article.title}
                    referenceNumber={article.reference_number}
                    onClose={() => setEditingArticle(null)}
                  />
                )}

                {/* Suggestions (expanded) */}
                <Collapsible open={expandedArticle === article.id}>
                  <CollapsibleContent>
                    {suggestions.length > 0 && (
                      <div className="mt-6 pt-6 border-t border-[hsl(var(--glass-border))]">
                        <h4 className="font-medium mb-3 flex items-center gap-2">
                          <Info className="w-4 h-4 text-primary" />
                          AI Formatting Suggestions
                        </h4>
                        <div className="space-y-2">
                          {suggestions.map((s, i) => (
                            <div
                              key={i}
                              className="flex items-start gap-3 p-3 rounded-lg bg-[hsl(var(--glass-bg))]"
                            >
                              {getSuggestionIcon(s.severity)}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium capitalize">{s.type.replace(/_/g, ' ')}</p>
                                <p className="text-sm text-muted-foreground">{s.message}</p>
                              </div>
                              <Badge
                                variant={
                                  s.severity === 'warning'
                                    ? 'destructive'
                                    : s.severity === 'improvement'
                                    ? 'default'
                                    : 'secondary'
                                }
                                className="shrink-0 text-xs"
                              >
                                {s.severity}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>
              </GlassCard>
            </motion.div>
          );
        })}

        {filteredArticles?.length === 0 && (
          <GlassCard className="text-center py-12">
            <FileText className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">No articles found</p>
          </GlassCard>
        )}
        {filteredArticles && (
          <SimplePager page={page} pageSize={PAGE_SIZE} total={filteredArticles.length} onPageChange={setPage} />
        )}
      </div>
    </DashboardLayout>
  );
}
