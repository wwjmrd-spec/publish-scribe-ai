import React, { useState, useMemo, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { GlassCard } from '@/components/layout/GlassCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { useQuery } from '@tanstack/react-query';
import { Send, Bell, Users, CheckCircle, AlertCircle, Mail, MessageSquare, Search, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { MANUAL_ADMIN_STATUSES } from '@/lib/articleStatus';
import { fetchNotificationAudience, uniqueEmailTargets } from '@/lib/notificationAudience';
import { BroadcastDeliveryPanel } from '@/components/admin/BroadcastDeliveryPanel';
import { buildBroadcastEmail, safeEmailUrl } from '../../../supabase/functions/_shared/glassEmail';

type Audience =
  | 'all'
  | 'pro'
  | 'new_signups'
  | 'new_submitters'
  | 'no_articles'
  | 'article_status'
  | 'specific';

type SendMethod = 'notification_only' | 'notification_and_email';

export default function AdminNotifications() {
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState('info');
  const [link, setLink] = useState('');
  const [audience, setAudience] = useState<Audience>('all');
  const [windowDays, setWindowDays] = useState(7);
  const [specificUserIds, setSpecificUserIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [articleStatus, setArticleStatus] = useState<string>('submitted');
  const [currencyFilter, setCurrencyFilter] = useState<'all' | 'INR' | 'USD'>('all');
  const [sendMethod, setSendMethod] = useState<SendMethod>('notification_only');
  const [emailProviderOverride, setEmailProviderOverride] = useState<string>('default');
  const [fromEmail, setFromEmail] = useState<string>('');
  const [includeCoAuthors, setIncludeCoAuthors] = useState(true);
  const [bannerUrl, setBannerUrl] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [extraEmails, setExtraEmails] = useState<string>('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleAt, setScheduleAt] = useState<string>(''); // datetime-local value
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{
    notifications: number;
    emailsSent: number;
    emailsFailed: number;
    scheduled?: boolean;
    scheduledFor?: string;
    results?: Array<{ email: string; name?: string | null; kind: 'recipient' | 'coauthor' | 'extra'; status: 'sent' | 'failed'; error?: string }>;
  } | null>(null);

  // Prefill from "Reuse" navigation state.
  useEffect(() => {
    const reuse = (location.state as any)?.reuse;
    if (!reuse) return;
    if (reuse.title) setTitle(reuse.title);
    if (reuse.message) setMessage(reuse.message);
    if (reuse.type) setType(reuse.type);
    if (reuse.link) setLink(reuse.link);
    if (reuse.extraEmails) {
      setSendMethod('notification_and_email');
      setExtraEmails(reuse.extraEmails);
    }
    // Clear state so a reload doesn't re-apply.
    navigate(location.pathname, { replace: true, state: {} });
  }, [location, navigate]);

  const { data: authorsData, isLoading: loadingAuthors, error: audienceError } = useQuery({
    queryKey: ['admin-notif-authors'],
    queryFn: fetchNotificationAudience,
    refetchInterval: 15000,
    refetchOnWindowFocus: 'always',
    staleTime: 0,
  });

  const targetIds = useMemo(() => {
    if (!authorsData) return [] as string[];
    const { profiles, subs, articles } = authorsData;
    const now = Date.now();
    const windowMs = windowDays * 24 * 60 * 60 * 1000;

    // Currency filter (top-level): keep only authors whose billing currency matches.
    const passesCurrency = (p: any) => {
      if (currencyFilter === 'all') return true;
      const cur = p.is_indian ? 'INR' : 'USD';
      return cur === currencyFilter;
    };

    let ids: string[] = [];

    if (audience === 'specific') {
      ids = specificUserIds;
    } else if (audience === 'all') {
      ids = profiles.filter(passesCurrency).map((p) => p.id);
    } else if (audience === 'pro') {
      const proIds = new Set(
        subs
          .filter((s) => s.plan_type !== 'free' && (!s.expires_at || new Date(s.expires_at).getTime() > now))
          .map((s) => s.user_id)
      );
      ids = profiles.filter((p) => proIds.has(p.id) && passesCurrency(p)).map((p) => p.id);
    } else if (audience === 'new_signups') {
      ids = profiles
        .filter((p) => p.created_at && now - new Date(p.created_at).getTime() <= windowMs && passesCurrency(p))
        .map((p) => p.id);
    } else if (audience === 'new_submitters') {
      const recent = new Set(
        articles
          .filter((a) => a.created_at && now - new Date(a.created_at).getTime() <= windowMs)
          .map((a) => a.author_id)
      );
      ids = profiles.filter((p) => recent.has(p.id) && passesCurrency(p)).map((p) => p.id);
    } else if (audience === 'no_articles') {
      const submitters = new Set(articles.map((a) => a.author_id));
      ids = profiles.filter((p) => !submitters.has(p.id) && passesCurrency(p)).map((p) => p.id);
    } else if (audience === 'article_status') {
      const matching = new Set(
        articles.filter((a) => a.status === articleStatus).map((a) => a.author_id)
      );
      ids = profiles.filter((p) => matching.has(p.id) && passesCurrency(p)).map((p) => p.id);
    }

    // For "specific", apply currency filter against profile lookup.
    if (audience === 'specific' && currencyFilter !== 'all') {
      const map = new Map(profiles.map((p) => [p.id, p]));
      ids = ids.filter((id) => {
        const p: any = map.get(id);
        return p ? passesCurrency(p) : true;
      });
    }

    return ids;
  }, [authorsData, audience, windowDays, specificUserIds, articleStatus, currencyFilter]);


  const targetRecipients = useMemo(() => {
    if (!authorsData) return [];
    const idSet = new Set(targetIds);
    return authorsData.profiles
      .filter((p) => idSet.has(p.id))
      .map((p) => ({
        user_id: p.id,
        email: p.email,
        name: p.full_name,
      }));
  }, [authorsData, targetIds]);

  const coAuthorsEnabled = sendMethod === 'notification_and_email' && includeCoAuthors && targetIds.length > 0;
  const coAuthorEmails = useMemo(() => {
    if (!authorsData || !coAuthorsEnabled) return [];
    const selectedIds = new Set(targetIds);
    const articleIds = new Set(authorsData.articles.filter(a=>selectedIds.has(a.author_id)).map(a=>a.id));
    const primaryEmails = new Set(targetRecipients.map(r=>r.email.trim().toLowerCase()));
    return uniqueEmailTargets(authorsData.coauthors.filter(c=>articleIds.has(c.article_id)))
      .filter(c=>!primaryEmails.has(c.email));
  }, [authorsData, coAuthorsEnabled, targetIds, targetRecipients]);

  const uploadBanner = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type) || file.size > 5*1024*1024) {
      toast({ title: 'Choose a PNG, JPEG, WebP or GIF under 5 MB', variant: 'destructive' }); return;
    }
    setUploadingBanner(true);
    try {
      const extension = { 'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif' }[file.type];
      const path = `banners/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from('email-assets').upload(path,file,{contentType:file.type});
      if (error) throw error;
      const { data } = supabase.storage.from('email-assets').getPublicUrl(path);
      setBannerUrl(data.publicUrl);
    } catch(error) { toast({title:'Banner upload failed',description:error instanceof Error?error.message:'Please try again',variant:'destructive'}); }
    finally { setUploadingBanner(false); }
  };

  const extraEmailList = useMemo(() => {
    if (sendMethod !== 'notification_and_email') return [] as string[];
    return extraEmails
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => /.+@.+\..+/.test(s));
  }, [extraEmails, sendMethod]);


  const emailAudienceTotal = uniqueEmailTargets([
    ...targetRecipients, ...(coAuthorsEnabled ? coAuthorEmails : []), ...extraEmailList.map(email=>({email})),
  ]).length;

  const handleSendNotification = async () => {
    if (!title.trim() || !message.trim()) {
      toast({ title: 'Missing fields', description: 'Please fill in title and message.', variant: 'destructive' });
      return;
    }
    if (targetIds.length === 0) {
      toast({ title: 'No recipients', description: 'No users match the selected audience.', variant: 'destructive' });
      return;
    }

    if (bannerUrl && !safeEmailUrl(bannerUrl, true)) {
      toast({title:'Banner must use a secure HTTPS image URL',variant:'destructive'}); return;
    }
    setSending(true);
    setResult(null);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Not authenticated');

      // Ensure we have a recipient (user_id + email) for every targetId.
      // Fall back to fetching profiles for ids missing from the cached author list
      // (e.g. "specific user" audience, or non-author users).
      let recipients = targetRecipients;
      const haveIds = new Set(recipients.map((r) => r.user_id));
      const missingIds = targetIds.filter((id) => !haveIds.has(id));
      if (missingIds.length > 0) {
        const { data: extra } = await supabase
          .from('profiles')
          .select('id, full_name, email')
          .in('id', missingIds);
        if (extra && extra.length > 0) {
          recipients = [
            ...recipients,
            ...extra.map((p) => ({ user_id: p.id, email: p.email, name: p.full_name })),
          ];
        }
      }

      // Email addresses are resolved server-side from auth.users (sign-in email).
      // Client-side we only need a valid user_id per recipient.
      recipients = recipients.filter((r) => !!r.user_id);

      if (recipients.length === 0) {
        throw new Error('No valid recipients found.');
      }

      // Scheduled send path: store the job; the cron worker will dispatch it later.
      if (scheduleEnabled) {
        if (!scheduleAt) throw new Error('Please choose a date and time.');
        const scheduledForIso = new Date(scheduleAt).toISOString();
        if (new Date(scheduledForIso).getTime() <= Date.now()) {
          throw new Error('Scheduled time must be in the future.');
        }
        const { data: sess } = await supabase.auth.getUser();
        const adminId = sess?.user?.id;
        if (!adminId) throw new Error('Not authenticated');

        const { error: insErr } = await supabase.from('scheduled_broadcasts').insert({
          title: title.trim(),
          message: message.trim(),
          notification_type: type,
          link: link.trim() || null,
          recipients,
          broadcast_options: { banner_url: bannerUrl || null, include_coauthors: includeCoAuthors, extra_emails: extraEmailList, article_status_context: audience === 'article_status' ? articleStatus : undefined },
          send_email: sendMethod === 'notification_and_email',
          email_provider_override:
            sendMethod === 'notification_and_email' && emailProviderOverride !== 'default'
              ? emailProviderOverride
              : null,
          email_from:
            sendMethod === 'notification_and_email' && fromEmail.trim() ? fromEmail.trim() : null,
          scheduled_for: scheduledForIso,
          created_by: adminId,
        });
        if (insErr) throw insErr;

        setResult({
          notifications: recipients.length,
          emailsSent: 0,
          emailsFailed: 0,
          scheduled: true,
          scheduledFor: scheduledForIso,
        });
        toast({
          title: 'Broadcast scheduled',
          description: `Will deliver to ${recipients.length} recipient${recipients.length === 1 ? '' : 's'} at ${new Date(scheduledForIso).toLocaleString()}.`,
        });

        setTitle('');
        setMessage('');
        setLink('');
        setType('info');
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-broadcast`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            title: title.trim(),
            message: message.trim(),
            type,
            link: link.trim() || null,
            recipients,
            banner_url: bannerUrl || null,
            article_status_context: audience === 'article_status' ? articleStatus : undefined,
            send_email: sendMethod === 'notification_and_email',
            email_provider_override:
              sendMethod === 'notification_and_email' && emailProviderOverride !== 'default'
                ? emailProviderOverride
                : undefined,
            email_from:
              sendMethod === 'notification_and_email' && fromEmail.trim()
                ? fromEmail.trim()
                : undefined,
            include_coauthors: sendMethod === 'notification_and_email' && includeCoAuthors,
            extra_emails: sendMethod === 'notification_and_email'
              ? extraEmails.split(/[\s,;]+/).map((s) => s.trim()).filter((s) => /.+@.+\..+/.test(s))
              : [],
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to send broadcast');
      }

      setActiveRunId(data.run_id || null);
      setResult(null);
      setTitle('');
      setMessage('');
      setLink('');
      setType('info');

      toast({
        title: 'Broadcast queued',
        description: `${data.notifications_sent} notifications created. ${data.email_total || 0} emails queued; follow delivery progress below.`,
      });

    } catch (err: any) {
      console.error('Failed to send broadcast:', err);
      toast({
        title: 'Failed to send',
        description: err?.message || 'An error occurred while sending.',
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  };

  const { data: recentBroadcasts } = useQuery({
    queryKey: ['admin-recent-broadcasts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('broadcast_runs')
        .select('id,title,options,created_at,notifications_sent,email_total,status')
        .order('created_at',{ascending:false}).limit(10);
      if(error)throw error;
      return (data || []).map(run=>{
        const options=run.options as {message?:string;type?:string;link?:string;banner_url?:string};
        return {...run,message:options.message || '',type:options.type || 'info',link:options.link || '',banner:options.banner_url || '',count:run.notifications_sent};
      });
    },
    refetchInterval:5000,
  });

  const sendTestToMe = async () => {
    if (!title.trim() || !message.trim()) {toast({title:'Add a title and message before sending a test',variant:'destructive'});return;}
    setSending(true);
    try {
      const {data:{user}}=await supabase.auth.getUser();
      if (!user) throw new Error('Please sign in again');
      const {data,error}=await supabase.functions.invoke('send-broadcast',{body:{title:`[Test] ${title.trim()}`,message:message.trim(),type,link:link.trim()||null,banner_url:bannerUrl||null,recipients:[{user_id:user.id}],send_email:true,email_provider_override:emailProviderOverride==='default'?undefined:emailProviderOverride,email_from:fromEmail.trim()||undefined}});
      if(error||data?.error)throw error||new Error(data.error);
      setActiveRunId(data.run_id);
      toast({title:'Test queued to your account only',description:'Check the delivery result below and your inbox.'});
    }catch(error){toast({title:'Test could not be queued',description:error instanceof Error?error.message:'Please try again',variant:'destructive'});}
    finally{setSending(false);}
  };

  const showWindow = audience === 'new_signups' || audience === 'new_submitters';

  return (
    <DashboardLayout type="admin">
      <div className="max-w-3xl mx-auto space-y-6">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-2xl font-bold font-display mb-1">Broadcast Notifications</h1>
          <p className="text-muted-foreground text-sm">Send targeted announcements to specific author groups.</p>
        </motion.div>

        <GlassCard className="p-6 space-y-5">
          <div className="flex items-center gap-2 text-primary mb-2">
            <Send className="w-5 h-5" />
            <span className="font-semibold">Compose Notification</span>
          </div>

          <div className="space-y-2">
            <Label>Audience</Label>
            <Select value={audience} onValueChange={(v) => setAudience(v as Audience)}>
              <SelectTrigger className="bg-muted/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">👥 All authors</SelectItem>
                <SelectItem value="pro">⭐ Pro members</SelectItem>
                <SelectItem value="new_signups">🆕 New signups</SelectItem>
                <SelectItem value="new_submitters">📄 New article submitters</SelectItem>
                <SelectItem value="no_articles">🕊️ Authors with no submissions</SelectItem>
                <SelectItem value="article_status">📌 Authors by article status</SelectItem>
                <SelectItem value="specific">🎯 Specific user(s)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Currency / region filter</Label>
            <Select value={currencyFilter} onValueChange={(v) => setCurrencyFilter(v as 'all' | 'INR' | 'USD')}>
              <SelectTrigger className="bg-muted/50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">🌍 All currencies</SelectItem>
                <SelectItem value="INR">🇮🇳 INR (Indian authors)</SelectItem>
                <SelectItem value="USD">🌐 USD (International authors)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Filters recipients by their billing currency. Useful for fee-related broadcasts (e.g. pending fee in INR vs USD).
            </p>
          </div>



          {audience === 'article_status' && (
            <div className="space-y-2">
              <Label>Article status</Label>
              <Select value={articleStatus} onValueChange={setArticleStatus}>
                <SelectTrigger className="bg-muted/50">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANUAL_ADMIN_STATUSES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Recipients: {targetIds.length} author{targetIds.length === 1 ? '' : 's'} with at least one article in this status.
              </p>
            </div>
          )}

          {showWindow && (
            <div className="space-y-2">
              <Label htmlFor="window-days">Within last (days)</Label>
              <Input
                id="window-days"
                type="number"
                min={1}
                max={365}
                value={windowDays}
                onChange={(e) => setWindowDays(Math.max(1, parseInt(e.target.value) || 7))}
                className="bg-muted/50"
              />
            </div>
          )}

          {audience === 'specific' && (
            <div className="space-y-2">
              <Label htmlFor="user-search">Search users (name, email, or ID)</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  id="user-search"
                  placeholder="Type to search..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="bg-muted/50 pl-9"
                />
              </div>

              {/* Search results */}
              {userSearch.trim() && authorsData && (
                <div className="max-h-56 overflow-y-auto rounded-md border border-border bg-muted/30">
                  {(() => {
                    const q = userSearch.trim().toLowerCase();
                    const matches = authorsData.profiles
                      .filter(
                        (p) =>
                          !specificUserIds.includes(p.id) &&
                          (p.id.toLowerCase().includes(q) ||
                            (p.email || '').toLowerCase().includes(q) ||
                            (p.full_name || '').toLowerCase().includes(q))
                      )
                      .slice(0, 20);
                    if (matches.length === 0) {
                      return (
                        <div className="p-3 text-xs text-muted-foreground">No users match.</div>
                      );
                    }
                    return matches.map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSpecificUserIds((prev) => [...prev, p.id]);
                          setUserSearch('');
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-muted text-sm border-b border-border/50 last:border-0"
                      >
                        <div className="font-medium">{p.full_name || '(no name)'}</div>
                        <div className="text-xs text-muted-foreground">{p.email}</div>
                        <div className="text-[10px] text-muted-foreground/70 font-mono">{p.id}</div>
                      </Button>
                    ));
                  })()}
                </div>
              )}

              {/* Selected chips */}
              {specificUserIds.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {specificUserIds.map((id) => {
                    const p = authorsData?.profiles.find((x) => x.id === id);
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 bg-primary/15 text-primary text-xs px-2 py-1 rounded-full"
                      >
                        <span className="truncate max-w-[180px]">
                          {p?.full_name || p?.email || id}
                        </span>
                        <Button
                          type="button"
                          onClick={() =>
                            setSpecificUserIds((prev) => prev.filter((x) => x !== id))
                          }
                          className="hover:bg-primary/20 rounded-full p-0.5"
                          aria-label="Remove"
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="notif-title">Title</Label>
            <Input
              id="notif-title"
              placeholder="e.g. New Feature Announcement 🎉"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="bg-muted/50"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="notif-message">Message</Label>
            <Textarea
              id="notif-message"
              placeholder="Write your notification message here..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className="bg-muted/50"
            />
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">
                Insert personalization tokens (replaced per recipient when sent):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  '{{author_name}}',
                  '{{author_email}}',
                  '{{author_country}}',
                  '{{currency}}',
                  '{{article_title}}',
                  '{{article_reference}}',
                  '{{article_status}}',
                  '{{page_count}}',
                ].map((tag) => (
                  <Button
                    key={tag}
                    type="button"
                    onClick={() => setMessage((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${tag}`)}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary hover:bg-primary/20 font-mono"
                  >
                    {tag}
                  </Button>
                ))}
              </div>
            </div>
          </div>


          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="bg-muted/50">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="info">ℹ️ Info</SelectItem>
                  <SelectItem value="success">✅ Success</SelectItem>
                  <SelectItem value="warning">⚠️ Warning</SelectItem>
                  <SelectItem value="reward">🎁 Reward</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="notif-link">Link (optional)</Label>
              <Input
                id="notif-link"
                placeholder="/author/articles"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                className="bg-muted/50"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Delivery Method</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                type="button"
                onClick={() => setSendMethod('notification_only')}
                className={`min-w-0 h-auto whitespace-normal flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-md border transition-all text-sm ${
                  sendMethod === 'notification_only'
                    ? 'bg-primary/15 border-primary text-primary font-medium'
                    : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                Notification only
              </Button>
              <Button
                type="button"
                onClick={() => setSendMethod('notification_and_email')}
                className={`min-w-0 h-auto whitespace-normal flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-md border transition-all text-sm ${
                  sendMethod === 'notification_and_email'
                    ? 'bg-primary/15 border-primary text-primary font-medium'
                    : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted'
                }`}
              >
                <Mail className="w-4 h-4" />
                Notification + Email
              </Button>
            </div>
          </div>

          {sendMethod === 'notification_and_email' && (
            <div className="space-y-2">
              <div className="space-y-2 mb-4">
                <Label htmlFor="banner-upload">Image banner (optional)</Label>
                <Input id="banner-upload" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={uploadingBanner || sending} onChange={e=>void uploadBanner(e.target.files?.[0])}/>
                <Input aria-label="Banner image URL" placeholder="https://…" value={bannerUrl} onChange={e=>setBannerUrl(e.target.value)}/>
                {uploadingBanner && <p className="text-xs text-muted-foreground">Uploading banner…</p>}
                {bannerUrl && <Button variant="ghost" size="sm" onClick={()=>setBannerUrl('')}><X className="w-4 h-4 mr-2"/>Remove banner</Button>}
              </div>
              <Label>Send via email server</Label>
              <Select value={emailProviderOverride} onValueChange={setEmailProviderOverride}>
                <SelectTrigger className="bg-muted/50">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default (configured in Settings, with fallback)</SelectItem>
                  <SelectItem value="resend">Resend</SelectItem>
                  <SelectItem value="aws-ses">AWS SES</SelectItem>
                  <SelectItem value="sendgrid">SendGrid</SelectItem>
                  <SelectItem value="mailgun">Mailgun</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Override the server used for this broadcast. Default uses the primary provider plus configured backups.
              </p>

              <div className="space-y-2 pt-2">
                <Label>From email address (optional)</Label>
                <Input
                  placeholder='e.g. "WWJMRD <noreply@wwjmrd.com>" or noreply@wwjmrd.com'
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  className="bg-muted/50"
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank to use the provider's default sender. Address must be verified with the selected server (AWS SES requires verification in your region).
                </p>
              </div>

              <div className="space-y-2 pt-2">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCoAuthors}
                    onChange={(e) => setIncludeCoAuthors(e.target.checked)}
                    className="mt-1"
                  />
                  <div>
                    <p className="text-sm font-medium">Also email co-authors</p>
                    <p className="text-xs text-muted-foreground">
                      Sends the email to every co-author listed on the recipients' articles (email only — no notification row).
                    </p>
                  </div>
                </label>
              </div>

              <div className="space-y-2 pt-2">
                <Label>Additional email addresses (optional)</Label>
                <Textarea
                  rows={2}
                  placeholder="comma or newline separated, e.g. editor@journal.com, board@journal.com"
                  value={extraEmails}
                  onChange={(e) => setExtraEmails(e.target.value)}
                  className="bg-muted/50"
                />
                <p className="text-xs text-muted-foreground">
                  These addresses also receive the email. Useful for previously-provided contacts or external collaborators.
                </p>
              </div>
            </div>
          )}


          <div className="space-y-2 pt-2 border-t border-border/40">
            <div className="flex items-center justify-between">
              <Label>Schedule for later</Label>
              <Button
                type="button"
                onClick={() => setScheduleEnabled((v) => !v)}
                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                  scheduleEnabled
                    ? 'bg-primary/15 border-primary text-primary'
                    : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted'
                }`}
              >
                {scheduleEnabled ? 'Scheduled' : 'Send immediately'}
              </Button>
            </div>
            {scheduleEnabled && (
              <>
                <Input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="bg-muted/50"
                  min={new Date(Date.now() + 60_000).toISOString().slice(0, 16)}
                />
                <p className="text-xs text-muted-foreground">
                  Stored in your local timezone and delivered to all recipients at that exact moment. The scheduler runs every 5 minutes.
                </p>
              </>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 gap-3 flex-wrap">
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                {loadingAuthors ? (
                  <span>Loading audience...</span>
                ) : (
                  <span>
                    {targetIds.length} author{targetIds.length === 1 ? '' : 's'}
                    {coAuthorsEnabled && coAuthorEmails ? ` + ${coAuthorEmails.length} co-author${coAuthorEmails.length === 1 ? '' : 's'}` : ''}
                    {extraEmailList.length > 0 ? ` + ${extraEmailList.length} extra` : ''}
                    {sendMethod === 'notification_and_email' ? ` · ${emailAudienceTotal} unique emails total` : ` · ${targetIds.length} notifications`}
                  </span>
                )}
              </div>
            </div>

            <Button onClick={handleSendNotification} disabled={sending || uploadingBanner || loadingAuthors || !!audienceError || targetIds.length === 0}>
              {sending ? (
                <GlassSpinner size="sm" />
              ) : (
                <>
                  {sendMethod === 'notification_and_email' ? (
                    <Mail className="w-4 h-4 mr-2" />
                  ) : (
                    <Bell className="w-4 h-4 mr-2" />
                  )}
                  {scheduleEnabled
                    ? 'Schedule Broadcast'
                    : sendMethod === 'notification_and_email'
                      ? 'Send Notification + Email'
                      : 'Send Notification'}
                </>
              )}
            </Button>
          </div>


          {audienceError && <p role="alert" className="text-destructive">Audience could not be loaded. Refresh before sending.</p>}
          {sending && <p role="status" className="text-sm text-primary">Preparing recipients and notifications…</p>}
          {sendMethod === 'notification_and_email' && title.trim() && message.trim() && <div className="space-y-2"><div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Email preview</h2><Button variant="outline" size="sm" onClick={sendTestToMe} disabled={sending || uploadingBanner}><Mail className="w-4 h-4 mr-2"/>Send test to me</Button></div><iframe title="Broadcast email preview" sandbox="" srcDoc={buildBroadcastEmail(title,message,link,bannerUrl)} className="w-full h-[420px] border border-border rounded-md"/></div>}
          {result !== null && (
            <motion.div
              initial={{ opacity: 0, y: 5 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-3"
            >
              {result.scheduled ? (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-primary/10 text-primary text-sm">
                  <CheckCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Queued {result.notifications} broadcast{result.notifications === 1 ? '' : 's'} for{' '}
                    {result.scheduledFor ? new Date(result.scheduledFor).toLocaleString() : 'later'}.
                  </span>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-3 rounded-lg bg-primary/10">
                      <p className="text-xs text-muted-foreground">Notifications</p>
                      <p className="text-xl font-semibold text-primary">{result.notifications}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-emerald-500/10">
                      <p className="text-xs text-muted-foreground">Emails sent</p>
                      <p className="text-xl font-semibold text-emerald-500">{result.emailsSent}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-destructive/10">
                      <p className="text-xs text-muted-foreground">Failed</p>
                      <p className="text-xl font-semibold text-destructive">{result.emailsFailed}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-500/10">
                      <p className="text-xs text-muted-foreground">Queued (pending)</p>
                      <p className="text-xl font-semibold text-amber-500">0</p>
                    </div>
                  </div>

                  {result.results && result.results.length > 0 && (
                    <details className="rounded-lg border border-border/40 bg-muted/20" open>
                      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">
                        Recipient list ({result.results.length})
                      </summary>
                      <div className="max-h-72 overflow-y-auto divide-y divide-border/40">
                        {result.results.map((r, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-medium truncate">{r.name || r.email}</p>
                              <p className="text-muted-foreground truncate">
                                {r.email} · {r.kind === 'coauthor' ? 'Co-author' : r.kind === 'extra' ? 'Extra' : 'Author'}
                              </p>
                              {r.error && (
                                <p className="text-destructive text-[10px] mt-0.5 truncate" title={r.error}>{r.error}</p>
                              )}
                            </div>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                r.status === 'sent'
                                  ? 'bg-emerald-500/15 text-emerald-500'
                                  : 'bg-destructive/15 text-destructive'
                              }`}
                            >
                              {r.status === 'sent' ? 'Sent' : 'Failed'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
            </motion.div>
          )}
        </GlassCard>

        <BroadcastDeliveryPanel activeRunId={activeRunId}/>

        {recentBroadcasts && recentBroadcasts.length >= 1 && (
          <GlassCard className="p-6">
            <h2 className="font-semibold mb-4 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-muted-foreground" />
              Recent Broadcasts — reuse for the same or new audience
            </h2>
            <div className="space-y-3">
              {recentBroadcasts.map((b, i) => (
                <div key={i} className="flex items-start justify-between gap-3 p-3 rounded-lg bg-muted/30">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm truncate">{b.title}</p>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{b.message}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="text-xs text-muted-foreground text-right break-words max-w-48">
                      {new Date(b.created_at).toLocaleDateString()} · {b.count} notifications · {b.email_total} emails · {b.status.replace(/_/g,' ')}
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTitle(b.title);
                        setMessage(b.message);
                        setType(b.type || 'info');
                        setLink(b.link);
                        setBannerUrl(b.banner);
                        setResult(null);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                        toast({ title: 'Loaded for reuse', description: 'Adjust audience and send again.' });
                      }}
                    >
                      Reuse
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>
        )}
      </div>
    </DashboardLayout>
  );
}
