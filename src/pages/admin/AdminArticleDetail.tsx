import { formatDiscoverySource, formatDiscoveryDetails } from '@/components/discovery/DiscoverySourceDialog';
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useParams, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { GlassCard } from '@/components/layout/GlassCard';
import { Button } from '@/components/ui/button';
import { DownloadButton } from '@/components/ui/DownloadButton';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  FileText,
  Download,
  Brain,
  Award,
  CheckCircle,
  XCircle,
  Clock,
  ArrowLeft,
  Mail,
  Send,
  Trash2,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Pencil,
  Globe,
  RefreshCw,
  Plus,
  Upload,
} from 'lucide-react';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { publishArticleToWwjmrd } from '@/lib/publishToWwjmrd';
import { publishDefaults } from '@/lib/publishDefaults';
import { WwjmrdPublishDialog } from '@/components/admin/WwjmrdPublishDialog';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import type { Database } from '@/integrations/supabase/types';
import { SendGalleyProofDialog } from '@/components/admin/SendGalleyProofDialog';
import { ChangeAuthorButton } from '@/components/admin/ChangeAuthorButton';
import { formatArticleStatus, getArticleStatusBadgeClass, MANUAL_ADMIN_STATUSES } from '@/lib/articleStatus';
import { resolveEdgeFunctionError } from '@/lib/edgeFunctionError';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AIReviewSection } from '@/components/admin/AIReviewSection';
import { FormattingSection } from '@/components/admin/FormattingSection';
import { EditCoAuthorDialog } from '@/components/admin/EditCoAuthorDialog';
import { DeleteCoAuthorButton } from '@/components/articles/DeleteCoAuthorButton';
import { AcceptanceLetterButton } from '@/components/articles/AcceptanceLetterButton';
import { AuthorUpdateReviewSection } from '@/components/admin/AuthorUpdateReviewSection';
import { ReplaceManuscriptDialog } from '@/components/articles/ReplaceManuscriptDialog';


type ArticleStatus = Database['public']['Enums']['article_status'];

export default function AdminArticleDetail() {
  const { articleId } = useParams<{ articleId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [isPublishDialogOpen, setIsPublishDialogOpen] = useState(false);
  const [isEditPublishDialogOpen, setIsEditPublishDialogOpen] = useState(false);
  const [isGalleyProofDialogOpen, setIsGalleyProofDialogOpen] = useState(false);
  const [isReplaceOpen, setIsReplaceOpen] = useState(false);
  const [wwjmrdPublish, setWwjmrdPublish] = useState<{ id: string; mode?: 'update' } | null>(null);
  const [isMissingDialogOpen, setIsMissingDialogOpen] = useState(false);
  const [missingNote, setMissingNote] = useState('');
  const [publishDetails, setPublishDetails] = useState({
    volume: '',
    issue: '',
    pageNumber: '',
    year: new Date().getFullYear().toString(),
    publishedLink: '',
    journal: 'WWJMRD' as 'WWJMRD' | 'WWJMER',
  });
  const [editPublishDetails, setEditPublishDetails] = useState({
    volume: '',
    issue: '',
    pageNumber: '',
    year: '',
    publishedLink: '',
  });
  const [isEditDetailsDialogOpen, setIsEditDetailsDialogOpen] = useState(false);
  const [editCoAuthor, setEditCoAuthor] = useState<any | null>(null);
  const [editDetails, setEditDetails] = useState({
    title: '',
    abstract: '',
    keywords: '',
    subject: '',
    author_name: '',
    author_affiliation: '',
    country: '',
    reason_of_research: '',
    page_count: '',
  });
  const [doiNumber, setDoiNumber] = React.useState('');


  const { data: article, isLoading } = useQuery({
    queryKey: ['admin-article-detail', articleId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('articles')
        .select(`
          *,
          profiles:author_id (full_name, email, country, affiliation),
          co_authors (id, first_name, last_name, name, email, affiliation, orcid, co_author_certificates (id, certificate_url, payment_status))
        `)
        .eq('id', articleId!)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!articleId,
  });

  React.useEffect(() => {
    if (article) setDoiNumber(((article as any).doi_number as string) || '');
  }, [article]);


  const updateStatusMutation = useMutation({
    mutationFn: async ({ status }: { status: ArticleStatus }) => {
      const { error } = await supabase
        .from('articles')
        .update({ status })
        .eq('id', articleId!);
      if (error) throw error;

      const notifyStatuses: ArticleStatus[] = ['under_review', 'manuscript_accepted', 'pending_fee', 'rejected'];
      if (notifyStatuses.includes(status) && article) {
        const authorProfile = article.profiles as any;
        if (authorProfile?.email) {
          try {
            await supabase.functions.invoke('send-email', {
              body: {
                to: authorProfile.email,
                template: 'article-status-change',
                data: {
                  authorName: authorProfile.full_name || 'Author',
                  articleTitle: article.title,
                  referenceNumber: article.reference_number,
                  status,
                },
              },
            });
          } catch (emailError) {
            console.error('Failed to send status email:', emailError);
          }
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
      queryClient.invalidateQueries({ queryKey: ['admin-articles'] });
      toast.success('Article status updated');
    },
    onError: (error) => {
      toast.error('Failed to update status: ' + error.message);
    },
  });

  const publishMutation = useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Not authenticated');

      const response = await supabase.functions.invoke('generate-certificate', {
        body: {
          articleId: article!.id,
          volume: publishDetails.volume,
          issue: publishDetails.issue,
          pageNumber: publishDetails.pageNumber,
          year: publishDetails.year,
          publishedLink: publishDetails.publishedLink || null,
          journal: publishDetails.journal,
        },
      });

      if (response.error) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
      queryClient.invalidateQueries({ queryKey: ['admin-articles'] });
      toast.success('Article published with certificate!');
      setIsPublishDialogOpen(false);

      const authorProfile = article!.profiles as any;
      const emailData = {
        authorName: authorProfile?.full_name || 'Author',
        authorEmail: authorProfile?.email || '',
        articleTitle: article!.title,
        referenceNumber: article!.reference_number,
        volume: publishDetails.volume,
        issue: publishDetails.issue,
        pageNumber: publishDetails.pageNumber,
        year: publishDetails.year,
        publishedLink: publishDetails.publishedLink || '',
        certificateNumber: data?.certificateNumber || article!.reference_number,
      };

      // Send published email to author
      try {
        if (authorProfile?.email) {
          await supabase.functions.invoke('send-email', {
            body: { to: authorProfile.email, template: 'article-published', data: emailData },
          });
        }
      } catch (emailError) {
        console.error('Failed to send published email to author:', emailError);
      }

      // Send published email to admin
      try {
        const { data: adminSettings } = await supabase
          .from('admin_settings')
          .select('setting_value')
          .eq('setting_key', 'admin_email')
          .maybeSingle();
        const adminEmail = adminSettings?.setting_value || 'shubhmeena23@gmail.com';
        await supabase.functions.invoke('send-email', {
          body: { to: adminEmail, template: 'article-published', data: emailData, isAdmin: true },
        });
      } catch (emailError) {
        console.error('Failed to send published email to admin:', emailError);
      }

      setPublishDetails({ volume: '', issue: '', pageNumber: '', year: new Date().getFullYear().toString(), publishedLink: '', journal: 'WWJMRD' });

      // Send referral reward emails if applicable
      try {
        const authorId = article!.author_id;
        const { data: referral } = await supabase
          .from('referrals')
          .select('*, referrer:profiles!referrals_referrer_id_fkey(email, full_name)')
          .eq('referred_id', authorId)
          .eq('status', 'rewarded')
          .order('rewarded_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (referral && referral.referrer) {
          const referrerProfile = referral.referrer as any;
          await supabase.functions.invoke('send-email', {
            body: {
              to: referrerProfile.email,
              template: 'referral-reward',
              data: {
                referrerName: referrerProfile.full_name,
                referredName: authorProfile?.full_name || 'Author',
                referredEmail: authorProfile?.email,
                articleTitle: article!.title,
                bonusDownloads: 2,
                rewardType: 'referrer',
              },
            },
          });

          if (authorProfile?.email) {
            await supabase.functions.invoke('send-email', {
              body: {
                to: authorProfile.email,
                template: 'referral-reward',
                data: {
                  referrerName: referrerProfile.full_name,
                  referredName: authorProfile.full_name,
                  articleTitle: article!.title,
                  bonusDownloads: 2,
                  rewardType: 'referred',
                },
              },
            });
          }
        }
      } catch (emailError) {
        console.error('Failed to send referral emails:', emailError);
      }
    },
    onError: (error) => {
      toast.error('Failed to publish: ' + error.message);
    },
  });

  const updatePublishMutation = useMutation({
    mutationFn: async () => {
      const response = await supabase.functions.invoke('generate-certificate', {
        body: {
          articleId: article!.id,
          volume: editPublishDetails.volume,
          issue: editPublishDetails.issue,
          pageNumber: editPublishDetails.pageNumber,
          year: editPublishDetails.year,
          publishedLink: editPublishDetails.publishedLink || null,
        },
      });
      if (response.error) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
      queryClient.invalidateQueries({ queryKey: ['admin-articles'] });
      toast.success('Publication details updated & certificate regenerated!');
      setIsEditPublishDialogOpen(false);

      // Send updated publication email to author
      const authorProfile = article!.profiles as any;
      try {
        if (authorProfile?.email) {
          await supabase.functions.invoke('send-email', {
            body: {
              to: authorProfile.email,
              template: 'article-published',
              data: {
                authorName: authorProfile.full_name || 'Author',
                articleTitle: article!.title,
                referenceNumber: article!.reference_number,
                volume: editPublishDetails.volume,
                issue: editPublishDetails.issue,
                pageNumber: editPublishDetails.pageNumber,
                year: editPublishDetails.year,
                publishedLink: editPublishDetails.publishedLink || '',
                certificateNumber: data?.certificateNumber || article!.reference_number,
              },
            },
          });
        }
      } catch (emailError) {
        console.error('Failed to send updated publish email:', emailError);
      }
    },
    onError: (error) => {
      toast.error('Failed to update: ' + error.message);
    },
  });

  const downloadMutation = useMutation({
    mutationFn: async ({ fileType }: { fileType: string }) => {
      const tid = toast.loading('Preparing file…');
      try {
        const response = await supabase.functions.invoke('get-document-url', {
          body: { articleId, fileType },
        });
        if (response.error) throw new Error(response.error.message);
        toast.success('File ready', { id: tid });
        return response.data;
      } catch (e) {
        toast.dismiss(tid);
        throw e;
      }
    },
    onSuccess: (data) => {
      if (data.url) window.open(data.url, '_blank');
    },
    onError: (error) => {
      toast.error('Failed to get download URL: ' + error.message);
    },
  });

  const fileNotReadableMutation = useMutation({
    mutationFn: async () => {
      const authorProfile = article!.profiles as any;
      const to = authorProfile?.email;
      if (!to) throw new Error('This author has no email address on file');
      const fileName = String((article as any).document_url || '').split('/').pop() || '';
      const emailData = {
        authorName: authorProfile?.full_name || article!.author_name || 'Author',
        authorEmail: to,
        articleTitle: article!.title,
        referenceNumber: article!.reference_number,
        articleId: article!.id,
        fileName,
      };
      const { error } = await supabase.functions.invoke('send-email', {
        body: { to, template: 'file-not-readable', data: emailData },
      });
      if (error) throw await resolveEdgeFunctionError(error, 'Failed to send email');

      await supabase.from('notifications').insert({
        user_id: article!.author_id,
        title: 'Manuscript file not readable ⚠️',
        message: `The file uploaded for "${article!.title}" (${article!.reference_number}) could not be opened by our system. Please upload your manuscript again as a .docx file from My Articles.`,
        type: 'warning',
        link: '/author/articles',
      });
    },
    onSuccess: () => toast.success('Re-submission request emailed to the author'),
    onError: (err: any) => toast.error(err.message || 'Failed to send email'),
  });

  const missingSectionsMutation = useMutation({
    mutationFn: async () => {
      const authorProfile = article!.profiles as any;
      const to = authorProfile?.email;
      if (!to) throw new Error('This author has no email address on file');
      const sections: string[] = ((article as any).missing_sections || []).map((s: string) => String(s));
      if (!sections.length) throw new Error('No missing sections are recorded for this article');
      const note = missingNote.trim().slice(0, 1000);
      const { error } = await supabase.functions.invoke('send-email', {
        body: {
          to,
          template: 'missing-sections',
          data: {
            authorName: article!.author_name || authorProfile?.full_name || 'Author',
            authorEmail: to,
            articleTitle: article!.title,
            referenceNumber: article!.reference_number,
            articleId: article!.id,
            articleUrl: `https://wwjmrdai.online/author/articles/${article!.id}`,
            missingSections: sections,
            missingSectionsText: sections.join(', '),
            adminNote: note || undefined,
          },
        },
      });
      if (error) throw await resolveEdgeFunctionError(error, 'Failed to send email');

      const { error: notifError } = await supabase.from('notifications').insert({
        user_id: article!.author_id,
        title: 'Missing required sections in your manuscript ⚠️',
        message: `Our screening of "${article!.title}" (${article!.reference_number}) could not find these required sections: ${sections.join(', ')}. Kindly add them and upload the revised manuscript from My Articles.${note ? ` Note from the editorial office: ${note}` : ''}`,
        type: 'warning',
        link: `/author/articles/${article!.id}`,
      });
      if (notifError) throw new Error('Email sent, but the notification could not be saved: ' + notifError.message);
    },
    onSuccess: () => {
      toast.success('Missing sections email and notification sent to the author');
      setIsMissingDialogOpen(false);
    },
    onError: (err: any) => toast.error(err.message || 'Failed to send'),
  });


  const updateDetailsMutation = useMutation({
    mutationFn: async () => {
      const payload: any = {
        title: editDetails.title.trim(),
        abstract: editDetails.abstract.trim() || null,
        subject: editDetails.subject.trim() || null,
        author_name: editDetails.author_name.trim() || null,
        author_affiliation: editDetails.author_affiliation.trim().slice(0, 300) || null,
        country: editDetails.country.trim() || null,
        reason_of_research: editDetails.reason_of_research.trim() || null,
        page_count: editDetails.page_count ? parseInt(editDetails.page_count, 10) : null,
        keywords: editDetails.keywords
          ? editDetails.keywords.split(',').map(k => k.trim()).filter(Boolean)
          : null,
      };
      const { error } = await supabase.from('articles').update(payload).eq('id', articleId!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Article details updated');
      setIsEditDetailsDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
    },
    onError: (err: any) => toast.error('Failed to update: ' + err.message),
  });

  const openEditDetails = () => {
    if (!article) return;
    setEditDetails({
      title: article.title || '',
      abstract: article.abstract || '',
      keywords: (article.keywords || []).join(', '),
      subject: article.subject || '',
      author_name: article.author_name || '',
      author_affiliation: (article as any).author_affiliation ?? (article.profiles as any)?.affiliation ?? '',
      country: article.country || '',
      reason_of_research: article.reason_of_research || '',
      page_count: (article as any).page_count ? String((article as any).page_count) : '',
    });
    setIsEditDetailsDialogOpen(true);
  };

  const sendReminderMutation = useMutation({
    mutationFn: async () => {
      const response = await supabase.functions.invoke('send-payment-reminder', {
        body: { articleId: article!.id },
      });
      if (response.error) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      toast.success(`Payment reminder sent (${data.remindersSent} email)`);
    },
    onError: (error) => {
      toast.error('Failed to send reminder: ' + error.message);
    },
  });

  const publishToWwjmrdMutation = useMutation({
    mutationFn: async (mode?: 'update') => {
      if (!article) throw new Error('Article not found');
      return publishArticleToWwjmrd(article.id, mode);
    },
    onSuccess: (data) => {
      if (data.warning) {
        toast.warning(data.warning, { duration: 12000 });
      } else {
        toast.success(
          data.updated
            ? `Article updated on WWJMRD (ID ${data.wwjmrd_article_id}, ${data.month} ${data.year}, #${data.order_number}).`
            : `Article successfully published to WWJMRD (ID ${data.wwjmrd_article_id}, ${data.month} ${data.year}, #${data.order_number}).`
        );
      }

      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
      queryClient.invalidateQueries({ queryKey: ['admin-articles'] });
      queryClient.invalidateQueries({ queryKey: ['publish-queue'] });
    },
    onError: (err: any) => toast.error('Publish to WWJMRD failed: ' + err.message),
  });


  const getStatusBadge = (status: string) => getArticleStatusBadgeClass(status);
  const formatStatus = (status: string) => formatArticleStatus(status);

  if (isLoading) {
    return (
      <DashboardLayout type="admin">
        <div className="flex items-center justify-center h-64">
          <GlassSpinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  if (!article) {
    return (
      <DashboardLayout type="admin">
        <div className="text-center py-12">
          <p className="text-muted-foreground">Article not found</p>
          <Button variant="outline" className="mt-4" onClick={() => navigate('/admin/articles')}>
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Articles
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout type="admin">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
        {/* Header */}
        <div className="mb-6">
          <Button variant="ghost" size="sm" onClick={() => navigate('/admin/articles')} className="mb-4">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to Articles
          </Button>
          <h1 className="font-display text-2xl md:text-3xl font-bold gradient-text mb-1">{article.title}</h1>
          <p className="text-muted-foreground font-mono text-sm">Reference: {article.reference_number}</p>
          <div className="mt-3"><AcceptanceLetterButton articleId={article.id} admin /></div>
        </div>

        {Array.isArray((article as any).missing_sections) && (article as any).missing_sections.length > 0 && (
          <GlassCard className="border-destructive/50 bg-destructive/5 mb-6">
            <div className="flex items-start gap-3">
              <div className="w-2 h-2 rounded-full bg-destructive mt-2" />
              <div className="flex-1">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="font-display font-semibold text-destructive">Missing Required Sections (flagged at submission)</h3>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => { setMissingNote(''); setIsMissingDialogOpen(true); }}
                    disabled={missingSectionsMutation.isPending}
                  >
                    <Send className="w-4 h-4 mr-2" /> Email &amp; Notify Author
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  The author chose to submit even though the AI scanner did not detect these sections in the manuscript:
                </p>
                <ul className="list-disc pl-5 mt-2 text-sm space-y-1">
                  {(article as any).missing_sections.map((s: string) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>
          </GlassCard>
        )}

        <Dialog open={isMissingDialogOpen} onOpenChange={setIsMissingDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Send missing sections request</DialogTitle>
              <DialogDescription>
                A formal email and a dashboard notification will be sent to{' '}
                {(article.profiles as any)?.email || 'the author'}, listing every missing section and asking them to upload a revised manuscript.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label className="text-xs text-muted-foreground">Sections that will be listed</Label>
                <ul className="list-disc pl-5 mt-1 text-sm space-y-0.5">
                  {((article as any).missing_sections || []).map((s: string) => <li key={s}>{s}</li>)}
                </ul>
              </div>
              <div>
                <Label htmlFor="missing-note">Note to the author (optional)</Label>
                <Textarea
                  id="missing-note"
                  value={missingNote}
                  maxLength={1000}
                  onChange={(e) => setMissingNote(e.target.value)}
                  placeholder="e.g. Please also add a conflict of interest statement."
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsMissingDialogOpen(false)}>Cancel</Button>
              <Button onClick={() => missingSectionsMutation.mutate()} disabled={missingSectionsMutation.isPending}>
                <Send className="w-4 h-4 mr-2" />
                {missingSectionsMutation.isPending ? 'Sending…' : 'Send Email & Notification'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Author Details */}
            <GlassCard>
              <div className="flex items-center justify-between mb-3 gap-2">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Author Details</h3>
                <ChangeAuthorButton
                  articleId={article.id}
                  currentAuthorId={article.author_id}
                  currentLabel={(article.profiles as any)?.full_name || (article.profiles as any)?.email || ''}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-muted-foreground">Submitted by (account)</label>
                  <p className="font-medium">{(article.profiles as any)?.full_name || 'N/A'}</p>
                  <p className="text-xs text-muted-foreground">{(article.profiles as any)?.email || ''}</p>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Display Name on Article</label>
                  <p className="text-sm">{article.author_name || 'N/A'}</p>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Country</label>
                  <p className="text-sm">{(article.profiles as any)?.country || 'N/A'}</p>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Account Affiliation</label>
                  <p className="text-sm">{(article.profiles as any)?.affiliation || 'N/A'}</p>
                </div>
              </div>
              {article.status === 'published' && (
                <div className="mt-4 pt-4 border-t border-[hsl(var(--glass-border))]">
                  <label className="text-xs text-muted-foreground block mb-1">Publication Tier (shown on public site)</label>
                  <Select
                    value={(article as any).published_tier || ''}
                    onValueChange={async (val) => {
                      const { error } = await supabase
                        .from('articles')
                        .update({ published_tier: val } as any)
                        .eq('id', article.id);
                      if (error) toast.error(error.message);
                      else {
                        toast.success(`Marked as ${val.toUpperCase()}`);
                        queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                      }
                    }}
                  >
                    <SelectTrigger className="w-48"><SelectValue placeholder="Choose tier…" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="free">Free</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </GlassCard>

            {/* Submission Details */}
            <GlassCard>
              <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Submission Details</h3>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const t = toast.loading('Retrying AI analysis...');
                      try {
                        const { data, error } = await supabase.functions.invoke('retry-article-analysis', {
                          body: { articleId },
                        });
                        if (error) throw error;
                        toast.success(
                          `Retry queued. Page count: ${data?.page_count_after ?? 'pending'}${data?.ai_review_triggered ? ' · AI review re-triggered' : ''}`,
                          { id: t }
                        );
                        queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                      } catch (e: any) {
                        toast.error(e?.message || 'Retry failed', { id: t });
                      }
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Retry AI Analysis
                  </Button>
                  <Button size="sm" variant="outline" onClick={openEditDetails}>
                    <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit Details
                  </Button>
                </div>
              </div>

                <div className="grid grid-cols-2 gap-4">
                  {article.author_name && (
                    <div>
                      <label className="text-xs text-muted-foreground">Author Name (on article)</label>
                      <p className="text-sm">{article.author_name}</p>
                    </div>
                  )}
                  <div>
                    <label className="text-xs text-muted-foreground">Author Affiliation (on article)</label>
                    <p className="text-sm">{(article as any).author_affiliation || (article.profiles as any)?.affiliation || 'N/A'}</p>
                  </div>
                  {((article as any).page_count || (article as any).author_declared_page_count) && (
                    <div>
                      <label className="text-xs text-muted-foreground">Page Count</label>
                      <p className="text-sm">📄 {(article as any).page_count ?? '—'} pages</p>
                      {((article as any).author_declared_page_count || (article as any).detected_page_count) && (
                        <p className="text-xs text-muted-foreground">
                          Author stated: {(article as any).author_declared_page_count ?? '—'} · Detected: {(article as any).detected_page_count ?? '—'}
                          {(article as any).author_declared_page_count && (article as any).detected_page_count
                            && (article as any).author_declared_page_count !== (article as any).detected_page_count && (
                            <span className="text-destructive font-medium"> · Please verify (use Edit Details to correct)</span>
                          )}
                        </p>
                      )}
                    </div>
                  )}
                  {article.country && (
                    <div>
                      <label className="text-xs text-muted-foreground">Article Country</label>
                      <p className="text-sm">{article.country}</p>
                    </div>
                  )}
                  {article.subject && (
                    <div>
                      <label className="text-xs text-muted-foreground">Subject</label>
                      <p className="text-sm">{article.subject}</p>
                    </div>
                  )}
                  {article.submission_target && (
                    <div>
                      <label className="text-xs text-muted-foreground">Publish Target (Author Choice)</label>
                      <p className="text-sm font-medium">
                        {article.submission_target === 'WWJMRD' ? '📘 WWJMRD' : article.submission_target === 'WWJMER' ? '📕 WWJMER' : article.submission_target}
                      </p>
                      {(article.submission_target === 'WWJMRD' || article.submission_target === 'WWJMER') && (
                        <a
                          href={article.submission_target === 'WWJMRD' ? 'https://wwjmrd.com/' : 'https://wwjmer.com/'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary hover:underline"
                        >
                          {article.submission_target === 'WWJMRD' ? 'wwjmrd.com' : 'wwjmer.com'}
                        </a>
                      )}
                    </div>
                  )}
                  {article.reason_of_research && (
                    <div className="col-span-2">
                      <label className="text-xs text-muted-foreground">Reason of Research</label>
                      <p className="text-sm mt-1">{article.reason_of_research}</p>
                    </div>
                  )}
                  {(article as any).discovery_source && (
                    <div className="col-span-2">
                      <label className="text-xs text-muted-foreground">How did they hear about us?</label>
                      <p className="text-sm mt-1">{formatDiscoverySource((article as any).discovery_source)}</p>
                      {formatDiscoveryDetails((article as any).discovery_details) && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {formatDiscoveryDetails((article as any).discovery_details)}
                        </p>
                      )}
                    </div>
                  )}

                </div>
              </GlassCard>

            {/* DOI */}
            <GlassCard className={article.doi_paid ? 'border-primary/30' : undefined}>
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">DOI</h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                    article.doi_paid
                      ? 'bg-emerald-500/20 text-emerald-500'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {article.doi_number ? 'DOI assigned' : article.doi_paid ? 'Paid — awaiting DOI' : 'Without DOI'}
                </span>
              </div>
              {article.doi_paid && (
                <p className="text-xs text-muted-foreground mb-2">
                  DOI fee paid{article.doi_paid_at ? ` on ${new Date(article.doi_paid_at).toLocaleDateString()}` : ''}.
                </p>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  className="glass-input font-mono text-sm"
                  placeholder="10.xxxx/wwjmrd.xxxx"
                  value={doiNumber}
                  onChange={(e) => setDoiNumber(e.target.value)}
                />
                <Button
                  size="sm"
                  onClick={async () => {
                    const { error } = await supabase
                      .from('articles')
                      .update({ doi_number: doiNumber.trim() || null } as any)
                      .eq('id', articleId!);
                    if (error) return toast.error('Could not save DOI: ' + error.message);
                    toast.success('DOI saved');
                    queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                  }}
                >
                  Save DOI
                </Button>
              </div>
            </GlassCard>


            {/* Abstract */}
            {article.abstract && (
              <GlassCard>
                <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Abstract</h3>
                <p className="text-sm leading-relaxed">{article.abstract}</p>
              </GlassCard>
            )}

            {/* Keywords */}
            {article.keywords && article.keywords.length > 0 && (
              <GlassCard>
                <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Keywords</h3>
                <div className="flex flex-wrap gap-2">
                  {article.keywords.map((keyword: string, i: number) => (
                    <span key={i} className="px-2 py-1 rounded-full bg-primary/20 text-primary text-xs">
                      {keyword}
                    </span>
                  ))}
                </div>
              </GlassCard>
            )}

            {/* Co-Authors */}
            <GlassCard>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Co-Authors</h3>
                  <Button size="sm" variant="outline" onClick={() => setEditCoAuthor({})}>
                    <Plus className="w-3 h-3 mr-1" /> Add Co-Author
                  </Button>
                </div>
                {(article as any)?.co_authors?.length > 0 ? (
                <div className="space-y-3">
                  {(article as any).co_authors.map((ca: any) => (
                    <div key={ca.id} className="flex items-start justify-between gap-3 p-3 rounded-lg bg-[hsl(var(--glass-bg))] border border-[hsl(var(--glass-border))]">
                      <div className="text-sm space-y-0.5">
                        <p className="font-medium">{ca.first_name || '—'} {ca.last_name || ''}</p>
                        <p className="text-muted-foreground text-xs">First name: {ca.first_name || '—'}</p>
                        <p className="text-muted-foreground text-xs">Last name: {ca.last_name || '—'}</p>
                        <p className="text-muted-foreground text-xs">{ca.email}</p>
                        {ca.affiliation && <p className="text-muted-foreground text-xs">{ca.affiliation}</p>}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <DeleteCoAuthorButton id={ca.id} name={ca.name} invalidateKeys={[[ 'admin-article-detail', articleId ]]} />
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setEditCoAuthor(ca)}
                        >
                          <Pencil className="w-3 h-3 mr-1" /> Edit
                        </Button>
                        {ca.co_author_certificates?.map((cert: any) => (
                          cert.certificate_url && (
                            <Button
                              key={cert.id}
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => window.open(cert.certificate_url, '_blank')}
                            >
                              <Download className="w-3 h-3 mr-1" /> Cert
                            </Button>
                          )
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                ) : <p className="text-sm text-muted-foreground">No co-authors on this article.</p>}
                <EditCoAuthorDialog
                  open={!!editCoAuthor}
                  onOpenChange={(v) => { if (!v) setEditCoAuthor(null); }}
                  coAuthor={editCoAuthor}
                   articleId={articleId}
                  invalidateKeys={[['admin-article-detail', articleId]]}
                />
              </GlassCard>

            {/* Publication Details */}
            {article.status === 'published' && article.volume && (
              <GlassCard className="border-green-500/20">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-medium text-green-400">Publication Details</h3>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      setEditPublishDetails({
                        volume: article.volume || '',
                        issue: article.issue || '',
                        pageNumber: article.page_number || '',
                        year: article.publication_year || '',
                        publishedLink: article.published_link || '',
                      });
                      setIsEditPublishDialogOpen(true);
                    }}
                  >
                    ✏️ Edit & Regenerate Certificate
                  </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                  <div>
                    <span className="text-muted-foreground">Volume:</span>
                    <p className="font-medium">{article.volume}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Issue:</span>
                    <p className="font-medium">{article.issue}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Pages:</span>
                    <p className="font-medium">{article.page_number}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Year:</span>
                    <p className="font-medium">{article.publication_year}</p>
                  </div>
                </div>
                {article.published_link && (
                  <div className="mt-3 text-sm">
                    <span className="text-muted-foreground">Published Link:</span>
                    <a href={article.published_link} target="_blank" rel="noopener noreferrer" className="ml-2 text-primary hover:underline break-all">
                      {article.published_link}
                    </a>
                  </div>
                )}
              </GlassCard>
            )}

            {/* Galley Proof Tracking */}
            {((article as any).galley_proof_status || (article as any).galley_proof_sent_at) && (
              <GlassCard>
                <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Galley Proof Tracking</h3>
                <div className="space-y-3">
                  {/* Sent */}
                  <div className={`p-3 rounded-lg border ${(article as any).galley_proof_sent_at ? 'bg-primary/5 border-primary/20' : 'bg-muted/30 border-border'}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Send className="w-4 h-4 text-primary" />
                        <span className="text-sm font-medium">Galley Proof Sent</span>
                      </div>
                      {(article as any).galley_proof_sent_at ? (
                        <span className="text-xs text-primary">{new Date((article as any).galley_proof_sent_at).toLocaleString()}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not sent</span>
                      )}
                    </div>
                    {(article as any).galley_proof_deadline && (
                      <p className="text-xs text-muted-foreground mt-1">Deadline: {new Date((article as any).galley_proof_deadline).toLocaleString()}</p>
                    )}
                  </div>

                  {/* Approved */}
                  <div className={`p-3 rounded-lg border ${(article as any).galley_proof_status === 'approved' ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-muted/30 border-border'}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 text-emerald-500" />
                        <span className="text-sm font-medium">Author Approved</span>
                      </div>
                      <span className={`text-xs ${(article as any).galley_proof_status === 'approved' ? 'text-emerald-500' : 'text-muted-foreground'}`}>
                        {(article as any).galley_proof_status === 'approved' ? '✅ Approved' : 'Pending'}
                      </span>
                    </div>
                    {(article as any).galley_proof_consent && (
                      <p className="text-xs text-emerald-500 mt-1">Consent given by author</p>
                    )}
                  </div>

                  {/* Revised */}
                  <div className={`p-3 rounded-lg border ${(article as any).galley_proof_status === 'revision_submitted' ? 'bg-amber-500/5 border-amber-500/20' : 'bg-muted/30 border-border'}`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <RotateCcw className="w-4 h-4 text-amber-500" />
                        <span className="text-sm font-medium">Revised Galley Proof</span>
                      </div>
                      <span className={`text-xs ${(article as any).galley_proof_status === 'revision_submitted' ? 'text-amber-500' : 'text-muted-foreground'}`}>
                        {(article as any).galley_proof_status === 'revision_submitted' ? '📝 Revision Received' : 'N/A'}
                      </span>
                    </div>
                    {(article as any).galley_proof_revision_url && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2 h-7 text-xs"
                        onClick={() => downloadMutation.mutate({ fileType: 'galley_proof_revision' })}
                        disabled={downloadMutation.isPending}
                      >
                        <Download className="w-3 h-3 mr-1" /> Download Revised File
                      </Button>
                    )}
                  </div>
                </div>
              </GlassCard>
            )}

            {/* Author-requested update review */}
            <AuthorUpdateReviewSection
              article={article}
              invalidateKeys={[['admin-article-detail', articleId], ['admin-articles']]}
            />

            {/* AI Review */}
            <AIReviewSection articleId={article.id} />

            {/* Article Formatting */}
            <FormattingSection articleId={article.id} />
          </div>

          {/* Sidebar - Status & Actions */}
          <div className="space-y-6">
            <GlassCard>
              <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Status</h3>
              <div className="flex flex-wrap gap-2">
                <span className={`inline-block px-3 py-1.5 rounded-full text-sm border ${getStatusBadge(article.status || '')}`}>
                  {formatStatus(article.status || '')}
                </span>
                {(article as any).galley_proof_status === 'revision_submitted' && (
                  <span className="inline-block px-3 py-1.5 rounded-full text-sm border bg-primary/20 text-primary border-primary/30">
                    Revised Galley Proof Submitted
                  </span>
                )}
                {article.publication_type === 'fast_track' && (
                  <span className="inline-block px-3 py-1.5 rounded-full text-sm border bg-purple-500/20 text-purple-400 border-purple-500/30">
                    ⚡ Fast Track
                  </span>
                )}
                {article.publication_type === 'fast_track' && (
                  <span className="inline-block px-3 py-1 rounded-full text-xs border bg-green-500/20 text-green-400 border-green-500/30">
                    ✅ Fee Paid
                  </span>
                )}
                {article.publication_type === 'normal' && (
                  <span className="inline-block px-3 py-1.5 rounded-full text-sm border bg-muted text-muted-foreground">
                    Normal
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Submitted: {new Date(article.created_at || '').toLocaleDateString()}
              </p>
            </GlassCard>

            <GlassCard>
              <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Actions</h3>
              <div className="flex flex-col gap-2 [&>button]:justify-start [&>button]:whitespace-normal [&>button]:text-left [&>button]:h-auto [&>button]:py-2 [&>button]:leading-tight">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-amber-400 hover:text-amber-300 border-amber-500/30"
                  onClick={() => {
                    if (!confirm('Email the author that this manuscript file is not readable and ask them to upload it again as a .docx file?')) return;
                    fileNotReadableMutation.mutate();
                  }}
                  disabled={fileNotReadableMutation.isPending}
                >
                  <Mail className="w-4 h-4 mr-2" />
                  {fileNotReadableMutation.isPending ? 'Sending request…' : 'File Not Readable — Ask Author to Resubmit'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateStatusMutation.mutate({ status: 'under_review' })}
                  disabled={updateStatusMutation.isPending}
                >
                  <Clock className="w-4 h-4 mr-2" /> Under Review
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-emerald-400 hover:text-emerald-300"
                  onClick={() => updateStatusMutation.mutate({ status: 'manuscript_accepted' })}
                  disabled={updateStatusMutation.isPending}
                >
                  <CheckCircle className="w-4 h-4 mr-2" /> Manuscript Accepted
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-orange-400 hover:text-orange-300"
                  onClick={() => updateStatusMutation.mutate({ status: 'pending_fee' })}
                  disabled={updateStatusMutation.isPending}
                >
                  Pending Fee
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-green-400 hover:text-green-300"
                  onClick={() => {
                    const target = (article.submission_target === 'WWJMER' ? 'WWJMER' : 'WWJMRD') as 'WWJMRD' | 'WWJMER';
                    // Pre-fill the popup from the article's saved publication details.
                    setPublishDetails({ ...publishDefaults(article as any), journal: target });
                    setIsPublishDialogOpen(true);
                  }}
                  disabled={updateStatusMutation.isPending || article.status === 'published'}
                >
                  <CheckCircle className="w-4 h-4 mr-2" /> Publish
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-green-400 hover:text-green-300 border-green-500/30"
                  onClick={() => {
                    setWwjmrdPublish({ id: article.id });
                  }}
                  disabled={
                    publishToWwjmrdMutation.isPending ||
                    article.status === 'published_to_wwjmrd'
                  }
                >
                  <Globe className="w-4 h-4 mr-2" />
                  {publishToWwjmrdMutation.isPending
                    ? 'Publishing to WWJMRD…'
                    : article.status === 'published_to_wwjmrd'
                      ? `Published to WWJMRD (ID ${(article as any).wwjmrd_article_id ?? ''})`
                      : 'Publish to WWJMRD'}
                </Button>
                {(article as any).wwjmrd_article_id && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-blue-400 hover:text-blue-300 border-blue-500/30"
                    onClick={() => {
                      setWwjmrdPublish({ id: article.id, mode: 'update' });
                    }}
                    disabled={publishToWwjmrdMutation.isPending}
                  >
                    <RefreshCw className="w-4 h-4 mr-2" />
                    {publishToWwjmrdMutation.isPending ? 'Updating…' : 'Update on WWJMRD'}
                  </Button>
                )}
                <label
                  className="flex items-center gap-2 text-xs text-muted-foreground px-2 py-1 rounded-md border border-border"
                  title="When on, author emails are sent to WWJMRD. To print them on the article too, use Update Author Details in the formatting editor."
                >
                  <Switch
                    checked={(article as any).include_author_emails === true}
                    onCheckedChange={async (val) => {
                      const { error } = await supabase
                        .from('articles')
                        .update({ include_author_emails: val } as any)
                        .eq('id', article.id);
                      if (error) { toast.error(error.message); return; }
                      toast.success(val
                        ? 'Author emails will be sent to WWJMRD. Use Update Author Details in the editor to print them on the article.'
                        : 'Author emails will not be sent to WWJMRD. Use Update Author Details in the editor to remove them from the article.');
                      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                    }}
                  />
                  Add author emails
                </label>

                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => updateStatusMutation.mutate({ status: 'rejected' })}
                  disabled={updateStatusMutation.isPending}
                >
                  <XCircle className="w-4 h-4 mr-2" /> Reject
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-amber-400 hover:text-amber-300"
                  onClick={async () => {
                    try {
                      const response = await supabase.functions.invoke('request-manuscript-revision', {
                        body: { articleId: article.id },
                      });

                      if (response.error) {
                        throw new Error(response.error.message);
                      }

                      if (!response.data?.success || response.data?.status !== 'revision_requested') {
                        throw new Error('Status update did not complete');
                      }

                      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                      queryClient.invalidateQueries({ queryKey: ['admin-articles'] });
                      toast.success('Revision requested — status updated');
                    } catch (err: any) {
                      toast.error('Failed to request revision: ' + err.message);
                    }
                  }}
                >
                  <RotateCcw className="w-4 h-4 mr-2" /> Request Manuscript Revise
                </Button>
                {article.status === 'pending_fee' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-amber-400 hover:text-amber-300"
                    onClick={() => sendReminderMutation.mutate()}
                    disabled={sendReminderMutation.isPending}
                  >
                    <Mail className="w-4 h-4 mr-2" />
                    {sendReminderMutation.isPending ? 'Sending...' : 'Send Payment Reminder'}
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="text-primary hover:text-primary"
                  onClick={() => setIsGalleyProofDialogOpen(true)}
                >
                  <Send className="w-4 h-4 mr-2" /> Send Galley Proof
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive border-destructive/30"
                  onClick={async () => {
                    if (!confirm('Are you sure you want to permanently delete this article? This action cannot be undone.')) return;
                    try {
                      await supabase.from('co_authors').delete().eq('article_id', article.id);
                      await supabase.from('article_reviews').delete().eq('article_id', article.id);
                      const { error } = await supabase.from('articles').delete().eq('id', article.id);
                      if (error) throw error;
                      toast.success('Article deleted successfully');
                      navigate('/admin/articles');
                    } catch (err: any) {
                      toast.error('Failed to delete article: ' + err.message);
                    }
                  }}
                >
                  <Trash2 className="w-4 h-4 mr-2" /> Delete Article
                </Button>
                {(article as any).galley_proof_status && (
                  <div className="text-xs text-muted-foreground px-1">
                    Galley Proof: <span className="capitalize font-medium text-foreground">{(article as any).galley_proof_status?.replace(/_/g, ' ')}</span>
                  </div>
                )}

                {/* Email Tracking */}
                <div className="pt-2 border-t border-border/50 space-y-1">
                  <p className="text-xs font-semibold text-muted-foreground uppercase">Email Tracking</p>
                  <div className="flex items-center gap-1.5 text-xs">
                    <Mail className="w-3 h-3" />
                    <span className="text-muted-foreground">Acceptance Email:</span>
                    {(article as any).manuscript_accepted_email_sent_at ? (
                      <span className="text-emerald-400">{new Date((article as any).manuscript_accepted_email_sent_at).toLocaleString()}</span>
                    ) : (
                      <span className="text-muted-foreground">Not sent</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <Mail className="w-3 h-3" />
                    <span className="text-muted-foreground">Fee Reminder:</span>
                    {(article as any).fee_reminder_email_sent_at ? (
                      <span className="text-orange-400">{new Date((article as any).fee_reminder_email_sent_at).toLocaleString()}</span>
                    ) : (
                      <span className="text-muted-foreground">Not sent</span>
                    )}
                  </div>
                </div>

                {/* Automation Control */}
                <div className="pt-2 border-t border-border/50 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase">Automation Control</p>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">
                      {(article as any).automation_paused ? '⏸ Automation Paused' : '▶ Automation Active'}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className={(article as any).automation_paused ? 'text-emerald-400' : 'text-amber-400'}
                      onClick={async () => {
                        const { error } = await supabase
                          .from('articles')
                          .update({ automation_paused: !(article as any).automation_paused } as any)
                          .eq('id', article.id);
                        if (error) {
                          toast.error('Failed to update automation');
                        } else {
                          toast.success((article as any).automation_paused ? 'Automation resumed' : 'Automation paused');
                          queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                        }
                      }}
                    >
                      {(article as any).automation_paused ? (
                        <><PlayCircle className="w-4 h-4 mr-1" /> Resume</>
                      ) : (
                        <><PauseCircle className="w-4 h-4 mr-1" /> Pause</>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                  <span className="text-sm text-muted-foreground">Allow Withdrawal</span>
                  <Switch
                    checked={(article as any).allow_withdrawal || false}
                    onCheckedChange={async (checked) => {
                      const { error } = await supabase
                        .from('articles')
                        .update({ allow_withdrawal: checked } as any)
                        .eq('id', article.id);
                      if (error) {
                        toast.error('Failed to update withdrawal permission');
                      } else {
                        toast.success(checked ? 'Withdrawal enabled for author' : 'Withdrawal disabled');
                        queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                      }
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                  <div className="flex flex-col">
                    <span className="text-sm text-muted-foreground">Author Edit Permission</span>
                    <span className="text-xs text-muted-foreground/70">
                      {(article as any).allow_author_edit === false
                        ? '🔒 Locked — author cannot edit, resubmit, or upload'
                        : '✏️ Unlocked — author can edit and resubmit'}
                    </span>
                  </div>
                  <Switch
                    checked={(article as any).allow_author_edit !== false}
                    onCheckedChange={async (checked) => {
                      const { error } = await supabase
                        .from('articles')
                        .update({
                          allow_author_edit: checked,
                          edit_lock_reason: checked ? 'Unlocked by admin' : 'Locked by admin',
                          edit_lock_updated_at: new Date().toISOString(),
                        } as any)
                        .eq('id', article.id);
                      if (error) {
                        toast.error('Failed to update lock: ' + error.message);
                      } else {
                        toast.success(checked ? 'Article unlocked for author' : 'Article locked');
                        queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                      }
                    }}
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/50">
                  <div className="flex flex-col">
                    <span className="text-sm text-muted-foreground">Author Can Upload Updated Manuscript</span>
                    <span className="text-xs text-muted-foreground/70">
                      {(article as any).allow_manuscript_replace
                        ? 'Allowed — the author can replace the file once'
                        : 'Off — only admins can replace the file'}
                    </span>
                  </div>
                  <Switch
                    checked={!!(article as any).allow_manuscript_replace}
                    onCheckedChange={async (checked) => {
                      const { error } = await supabase
                        .from('articles')
                        .update({ allow_manuscript_replace: checked } as any)
                        .eq('id', article.id);
                      if (error) {
                        toast.error('Failed to update permission: ' + error.message);
                        return;
                      }
                      if (checked) {
                        await supabase.from('notifications').insert({
                          user_id: article.author_id,
                          title: 'You can upload an updated manuscript 📄',
                          message: `You can now upload an updated manuscript file for "${article.title}" (${article.reference_number}) from the article details page.`,
                          type: 'info',
                          link: `/author/articles/${article.id}`,
                        });
                      }
                      toast.success(checked ? 'Author can now upload an updated manuscript' : 'Manuscript upload turned off for author');
                      queryClient.invalidateQueries({ queryKey: ['admin-article-detail', articleId] });
                    }}
                  />
                </div>

              </div>
            </GlassCard>

            <GlassCard>
              <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Downloads</h3>
              <div className="flex flex-col gap-2">
                {article.document_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'document' } as any)}>
                    Document
                  </DownloadButton>
                )}
                <Button variant="outline" size="sm" onClick={() => setIsReplaceOpen(true)}>
                  <Upload className="w-4 h-4 mr-2" /> Upload Updated Manuscript
                </Button>
                {(article as any).manuscript_replaced_at && (
                  <span className="text-xs text-muted-foreground px-1">
                    File last replaced {new Date((article as any).manuscript_replaced_at).toLocaleString()}
                  </span>
                )}
                {(article as any).copyright_form_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'copyright_form' } as any)}>
                    Copyright Form
                  </DownloadButton>
                )}
                {!(article as any).copyright_form_url && (
                  <span className="text-xs text-amber-400 px-1">⚠ Copyright form not submitted</span>
                )}
                {article.certificate_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'certificate' } as any)}>
                    Certificate
                  </DownloadButton>
                )}
                {article.review_report_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'review_report' } as any)}>
                    Review Report
                  </DownloadButton>
                )}
                {(article as any).galley_proof_revision_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'galley_proof_revision' } as any)}>
                    Revised Galley Proof
                  </DownloadButton>
                )}
                {(article as any).galley_proof_word_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'galley_proof_word' } as any)}>
                    Galley Proof (Word)
                  </DownloadButton>
                )}
                {(article as any).galley_proof_pdf_url && (
                  <DownloadButton size="sm" onDownload={() => downloadMutation.mutateAsync({ fileType: 'galley_proof_pdf' } as any)}>
                    Galley Proof (PDF)
                  </DownloadButton>
                )}
                <Button variant="outline" size="sm" onClick={() => navigate(`/admin/ai-review?articleId=${article.id}`)}>
                  <Brain className="w-4 h-4 mr-2" /> AI Review
                </Button>
              </div>
            </GlassCard>
          </div>
        </div>
      </motion.div>

      <ReplaceManuscriptDialog
        open={isReplaceOpen}
        onOpenChange={setIsReplaceOpen}
        article={article}
        coAuthors={(article as any).co_authors || []}
        isAdmin
        invalidateKeys={[['admin-article-detail', articleId]]}
      />

      <WwjmrdPublishDialog
        articleId={wwjmrdPublish?.id ?? null}
        mode={wwjmrdPublish?.mode}
        onClose={() => setWwjmrdPublish(null)}
        onConfirm={(_id, mode) => publishToWwjmrdMutation.mutate(mode)}
      />

      {/* Publish Dialog */}
      <Dialog open={isPublishDialogOpen} onOpenChange={setIsPublishDialogOpen}>
        <DialogContent className="glass-card-strong">
          <DialogHeader>
            <DialogTitle className="gradient-text">Publish Article & Generate Certificate</DialogTitle>
            <DialogDescription>These details were filled in from the article. Check them, correct anything if needed, then confirm to publish and create the author e-certificate.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="journal">Publish in Journal</Label>
              <Select
                value={publishDetails.journal}
                onValueChange={(v) => setPublishDetails(prev => ({ ...prev, journal: v as 'WWJMRD' | 'WWJMER' }))}
              >
                <SelectTrigger id="journal" className="glass-input">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WWJMRD">WWJMRD — World Wide Journal of Multidisciplinary Research and Development</SelectItem>
                  <SelectItem value="WWJMER">WWJMER — World Wide Journal of Multidisciplinary Education and Research</SelectItem>
                </SelectContent>
              </Select>
              {article?.submission_target && (
                <p className="text-xs text-muted-foreground">
                  Author requested: <span className="font-medium">{article.submission_target}</span>
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="volume">Volume</Label>
                <Input id="volume" placeholder="e.g., 11" value={publishDetails.volume} onChange={(e) => setPublishDetails(prev => ({ ...prev, volume: e.target.value }))} className="glass-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="issue">Issue</Label>
                <Input id="issue" placeholder="e.g., 12" value={publishDetails.issue} onChange={(e) => setPublishDetails(prev => ({ ...prev, issue: e.target.value }))} className="glass-input" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="pageNumber">Page Number</Label>
                <Input id="pageNumber" placeholder="e.g., 30-32" value={publishDetails.pageNumber} onChange={(e) => setPublishDetails(prev => ({ ...prev, pageNumber: e.target.value }))} className="glass-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="year">Year</Label>
                <Input id="year" placeholder="e.g., 2025" value={publishDetails.year} onChange={(e) => setPublishDetails(prev => ({ ...prev, year: e.target.value }))} className="glass-input" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="publishedLink">Abstract Page Link (optional)</Label>
              <Input id="publishedLink" placeholder="e.g., https://wwjmrd.com/vol11/issue12/article-1" value={publishDetails.publishedLink} onChange={(e) => setPublishDetails(prev => ({ ...prev, publishedLink: e.target.value }))} className="glass-input" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsPublishDialogOpen(false)}>Cancel</Button>
            <Button className="gradient-primary" onClick={() => publishMutation.mutate()} disabled={publishMutation.isPending || !publishDetails.volume || !publishDetails.issue || !publishDetails.pageNumber || !publishDetails.year}>
              {publishMutation.isPending ? (<><GlassSpinner size="sm" className="mr-2" />Generating...</>) : (<><Award className="w-4 h-4 mr-2" />Publish & Generate Certificate</>)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Publication Details Dialog */}
      <Dialog open={isEditPublishDialogOpen} onOpenChange={setIsEditPublishDialogOpen}>
        <DialogContent className="glass-card-strong">
          <DialogHeader>
            <DialogTitle className="gradient-text">Update Publication Details</DialogTitle>
            <DialogDescription>Edit publication details and regenerate the certificate</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-volume">Volume</Label>
                <Input id="edit-volume" placeholder="e.g., 11" value={editPublishDetails.volume} onChange={(e) => setEditPublishDetails(prev => ({ ...prev, volume: e.target.value }))} className="glass-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-issue">Issue</Label>
                <Input id="edit-issue" placeholder="e.g., 12" value={editPublishDetails.issue} onChange={(e) => setEditPublishDetails(prev => ({ ...prev, issue: e.target.value }))} className="glass-input" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edit-pageNumber">Page Number</Label>
                <Input id="edit-pageNumber" placeholder="e.g., 30-32" value={editPublishDetails.pageNumber} onChange={(e) => setEditPublishDetails(prev => ({ ...prev, pageNumber: e.target.value }))} className="glass-input" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-year">Year</Label>
                <Input id="edit-year" placeholder="e.g., 2025" value={editPublishDetails.year} onChange={(e) => setEditPublishDetails(prev => ({ ...prev, year: e.target.value }))} className="glass-input" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-publishedLink">Published Article Link (optional)</Label>
              <Input id="edit-publishedLink" placeholder="e.g., https://wwjmrd.com/vol11/issue12/article-1" value={editPublishDetails.publishedLink} onChange={(e) => setEditPublishDetails(prev => ({ ...prev, publishedLink: e.target.value }))} className="glass-input" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditPublishDialogOpen(false)}>Cancel</Button>
            <Button className="gradient-primary" onClick={() => updatePublishMutation.mutate()} disabled={updatePublishMutation.isPending || !editPublishDetails.volume || !editPublishDetails.issue || !editPublishDetails.pageNumber || !editPublishDetails.year}>
              {updatePublishMutation.isPending ? (<><GlassSpinner size="sm" className="mr-2" />Updating...</>) : (<><Award className="w-4 h-4 mr-2" />Update & Regenerate Certificate</>)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Article Details Dialog */}
      <Dialog open={isEditDetailsDialogOpen} onOpenChange={setIsEditDetailsDialogOpen}>
        <DialogContent className="glass-card-strong max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="gradient-text">Edit Article Details</DialogTitle>
            <DialogDescription>Update article metadata, page count, and submission information.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="ed-title">Title</Label>
              <Input id="ed-title" className="glass-input" value={editDetails.title} onChange={(e) => setEditDetails(p => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-author">Author Name (on article)</Label>
              <Input id="ed-author" className="glass-input" value={editDetails.author_name} onChange={(e) => setEditDetails(p => ({ ...p, author_name: e.target.value }))} />
              <p className="text-xs text-muted-foreground">Can differ from the account that submitted the article. Used on certificates and the published article.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-author-aff">Author Affiliation (on article)</Label>
              <Input id="ed-author-aff" className="glass-input" maxLength={300} value={editDetails.author_affiliation} onChange={(e) => setEditDetails(p => ({ ...p, author_affiliation: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="ed-pages">Page Count</Label>
                <Input id="ed-pages" type="number" min={1} className="glass-input" value={editDetails.page_count} onChange={(e) => setEditDetails(p => ({ ...p, page_count: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ed-country">Article Country</Label>
                <Input id="ed-country" className="glass-input" value={editDetails.country} onChange={(e) => setEditDetails(p => ({ ...p, country: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-subject">Subject</Label>
              <Input id="ed-subject" className="glass-input" value={editDetails.subject} onChange={(e) => setEditDetails(p => ({ ...p, subject: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-keywords">Keywords (comma-separated)</Label>
              <Input id="ed-keywords" className="glass-input" value={editDetails.keywords} onChange={(e) => setEditDetails(p => ({ ...p, keywords: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-abstract">Abstract</Label>
              <Textarea id="ed-abstract" rows={5} className="glass-input" value={editDetails.abstract} onChange={(e) => setEditDetails(p => ({ ...p, abstract: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ed-reason">Reason of Research</Label>
              <Textarea id="ed-reason" rows={3} className="glass-input" value={editDetails.reason_of_research} onChange={(e) => setEditDetails(p => ({ ...p, reason_of_research: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDetailsDialogOpen(false)}>Cancel</Button>
            <Button className="gradient-primary" onClick={() => updateDetailsMutation.mutate()} disabled={updateDetailsMutation.isPending || !editDetails.title.trim()}>
              {updateDetailsMutation.isPending ? (<><GlassSpinner size="sm" className="mr-2" />Saving...</>) : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Galley Proof Dialog */}
      {article && (
        <SendGalleyProofDialog
          open={isGalleyProofDialogOpen}
          onOpenChange={setIsGalleyProofDialogOpen}
          article={article}
        />
      )}
    </DashboardLayout>
  );
}
