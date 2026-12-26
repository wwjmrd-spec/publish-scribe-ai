import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Globe } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { carryForwardPageRange, isValidPageRange, type PageRangeRow } from '@/lib/publishDefaults';

interface Props {
  articleId: string | null;
  mode?: 'update';
  onClose: () => void;
  /** Called after the page number is confirmed (and saved when it changed). */
  onConfirm: (articleId: string, mode?: 'update') => void;
}

const COLS = 'id, reference_number, title, issue, volume, publication_year, published_to_wwjmrd_at, wwjmrd_article_id, page_number';

/** Checks and confirms the page number before an article is sent to WWJMRD. */
export function WwjmrdPublishDialog({ articleId, mode, onClose, onConfirm }: Props) {
  const [range, setRange] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['wwjmrd-publish-page-check', articleId, mode],
    enabled: !!articleId,
    staleTime: 0,
    queryFn: async () => {
      const { data: article, error: aErr } = await supabase
        .from('articles').select(`${COLS}, page_count`).eq('id', articleId!).single();
      if (aErr) throw aErr;
      const since = new Date();
      since.setMonth(since.getMonth() - 14);
      const { data: published, error: pErr } = await supabase
        .from('articles').select(COLS)
        .not('wwjmrd_article_id', 'is', null)
        .gte('published_to_wwjmrd_at', since.toISOString())
        .order('published_to_wwjmrd_at', { ascending: false })
        .limit(1000);
      if (pErr) throw pErr;
      return { article, carry: carryForwardPageRange(article as any, (published || []) as PageRangeRow[]) };
    },
  });

  const saved = String((data?.article as any)?.page_number || '').trim();
  // A new publication carries forward; an update keeps the article's own pages.
  const suggested = mode === 'update' && saved ? saved : data?.carry.suggested || '';

  React.useEffect(() => {
    if (data) setRange(suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, articleId, mode]);

  const valid = isValidPageRange(range);

  const confirm = async () => {
    if (!articleId || !valid) return;
    const value = range.replace(/\s+/g, '');
    setSaving(true);
    try {
      if (value !== saved) {
        const { data: rows, error: upErr } = await supabase
          .from('articles').update({ page_number: value }).eq('id', articleId).select('id');
        if (upErr) throw upErr;
        if (!rows?.length) throw new Error('The page number could not be saved.');
      }
      onConfirm(articleId, mode);
      onClose();
    } catch (e: any) {
      toast.error('Could not save the page number: ' + (e?.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  };

  const last = data?.carry.last;

  return (
    <Dialog open={!!articleId} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="glass-card-strong sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="gradient-text">
            {mode === 'update' ? 'Update on WWJMRD' : 'Publish to WWJMRD'} — check page number
          </DialogTitle>
          <DialogDescription>
            {(data?.article as any)?.reference_number
              ? `${(data!.article as any).reference_number} · ${(data!.article as any).title}`
              : 'Checking the page number…'}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <p className="text-sm text-muted-foreground py-6">Checking the last published article…</p>
        ) : error ? (
          <p className="text-sm text-destructive py-6">Could not check page numbers: {(error as any).message}</p>
        ) : data ? (
          <div className="space-y-4 py-2 text-sm">
            <div className="rounded-lg border border-[hsl(var(--glass-border))] p-3 space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Last published this month</span>
                <span className="font-medium text-right">
                  {last ? `${last.reference_number || ''} · pages ${last.page_number}` : 'None yet — new month starts at 1'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">This article</span>
                <span className="font-medium">{data.carry.pages} page{data.carry.pages === 1 ? '' : 's'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Saved page number</span>
                <span className="font-medium">{saved || 'Not set'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Carried forward</span>
                <span className="font-semibold text-primary">{data.carry.suggested}</span>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="wwjmrd-page-range">Page number to publish with</Label>
              <Input
                id="wwjmrd-page-range"
                value={range}
                onChange={(e) => setRange(e.target.value)}
                placeholder="e.g., 11-15"
                className="glass-input"
              />
              {!valid && range && (
                <p className="text-xs text-destructive">Enter a range such as 11-15 (the last page cannot be before the first).</p>
              )}
              {valid && saved && range.replace(/\s+/g, '') !== saved && (
                <p className="text-xs text-amber-400">
                  The saved page number {saved} will change to {range.replace(/\s+/g, '')}. The PDF sent to the journal is numbered from the new first page.
                </p>
              )}
              {valid && range.replace(/\s+/g, '') !== suggested && (
                <button type="button" className="text-xs text-primary underline" onClick={() => setRange(suggested)}>
                  Use {suggested}
                </button>
              )}
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button className="gradient-primary" onClick={confirm} disabled={!data || !valid || saving}>
            <Globe className="w-4 h-4 mr-2" />
            {saving ? 'Saving…' : mode === 'update' ? 'Update on WWJMRD' : 'Publish to WWJMRD'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
