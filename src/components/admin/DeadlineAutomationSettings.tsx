import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, Eye, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { GlassCard } from '@/components/layout/GlassCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { resolveEdgeFunctionError } from '@/lib/edgeFunctionError';
import {
  DEFAULT_DEADLINE_POLICY, parseDeadlinePolicy, type DeadlinePolicy,
} from '../../../supabase/functions/_shared/deadlineRules';

const KEY = 'deadline_automation';

interface Preview {
  galley: { reminders: number; approved: number; items: { reference: string; action: string }[] };
  inactive: { wouldWarn: number; rejected: number; items: { reference: string; action: string; status: string }[] };
}

/** Admin switches for galley proof reminders/auto-approval and the inactive-article warning. */
export function DeadlineAutomationSettings() {
  const queryClient = useQueryClient();
  const [policy, setPolicy] = useState<DeadlinePolicy>(DEFAULT_DEADLINE_POLICY);
  const [preview, setPreview] = useState<Preview | null>(null);

  const { isLoading, error } = useQuery({
    queryKey: ['deadline-automation-policy'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('admin_settings').select('setting_value').eq('setting_key', KEY).maybeSingle();
      if (error) throw error;
      const parsed = parseDeadlinePolicy(data?.setting_value);
      setPolicy(parsed);
      return parsed;
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      const value = JSON.stringify(parseDeadlinePolicy(policy));
      const { data: existing, error: readError } = await supabase
        .from('admin_settings').select('id').eq('setting_key', KEY).maybeSingle();
      if (readError) throw readError;
      const write = existing
        ? supabase.from('admin_settings').update({ setting_value: value, updated_at: new Date().toISOString() }).eq('id', existing.id)
        : supabase.from('admin_settings').insert({ setting_key: KEY, setting_value: value });
      const { data, error } = await write.select('setting_value').single();
      if (error) throw error;
      if (data.setting_value !== value) throw new Error('The settings could not be confirmed. Please try again.');
    },
    onSuccess: () => {
      toast.success('Deadline automation saved');
      queryClient.invalidateQueries({ queryKey: ['deadline-automation-policy'] });
    },
    onError: (e: any) => toast.error('Could not save: ' + (e?.message || 'Unknown error')),
  });

  const runPreview = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('article-deadline-automation', { body: { dryRun: true } });
      if (error) throw await resolveEdgeFunctionError(error, 'Preview failed');
      if (data?.error) throw new Error(data.error);
      return data as Preview;
    },
    onSuccess: (data) => setPreview(data),
    onError: (e: any) => toast.error('Preview failed: ' + (e?.message || 'Unknown error')),
  });

  if (isLoading) return null;
  if (error) return <p className="text-destructive text-sm">Deadline automation settings could not load. Refresh to try again.</p>;

  return (
    <GlassCard>
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center">
          <AlarmClock className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="font-display text-xl font-semibold">Deadline Automation</h2>
          <p className="text-sm text-muted-foreground">Checked every hour. Saved changes apply from the next check.</p>
        </div>
      </div>

      <div className="space-y-6">
        <div className="p-4 rounded-lg border border-[hsl(var(--glass-border))] space-y-2">
          <label className="flex items-center justify-between gap-4">
            <span className="font-medium">Galley proof reminders and automatic approval</span>
            <span className="flex items-center gap-2 text-sm">
              {policy.galleyEnabled ? 'On' : 'Off'}
              <Switch
                aria-label="Galley proof reminders and automatic approval"
                checked={policy.galleyEnabled}
                onCheckedChange={(galleyEnabled) => setPolicy((p) => ({ ...p, galleyEnabled }))}
              />
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            The author is reminded by email and notification every day after the galley proof is sent. At the deadline
            the proof is treated as approved and moves to the publish queue. If the author extends the deadline, only
            one reminder is sent, on the last date.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-[hsl(var(--glass-border))] space-y-3">
          <label className="flex items-center justify-between gap-4">
            <span className="font-medium">Inactive article warning and automatic rejection</span>
            <span className="flex items-center gap-2 text-sm">
              {policy.inactiveEnabled ? 'On' : 'Off — turn on to start'}
              <Switch
                aria-label="Inactive article warning and automatic rejection"
                checked={policy.inactiveEnabled}
                onCheckedChange={(inactiveEnabled) => setPolicy((p) => ({ ...p, inactiveEnabled }))}
              />
            </span>
          </label>
          <p className="text-xs text-muted-foreground">
            Articles still waiting on the author (fee pending, payment failed, accepted free with DOI fee unpaid,
            revision requested) get a warning once they are older than the age below. With no response in the given
            days the article is marked Rejected; the record is kept and can be restored. Articles with automation
            paused, or with a fee date the author has promised, are skipped. Up to 40 warnings are sent per hour.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="inactive-months">Warn when older than (months)</Label>
              <Input
                id="inactive-months" type="number" min={1} max={24} value={policy.months}
                onChange={(e) => setPolicy((p) => ({ ...p, months: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="inactive-grace">Reject after no response for (days)</Label>
              <Input
                id="inactive-grace" type="number" min={1} max={30} value={policy.graceDays}
                onChange={(e) => setPolicy((p) => ({ ...p, graceDays: Number(e.target.value) }))}
              />
            </div>
          </div>
        </div>

        {preview && (
          <div className="p-4 rounded-lg bg-[hsl(var(--glass-bg))] border border-[hsl(var(--glass-border))] text-sm space-y-1" data-testid="deadline-preview">
            <p><strong>If the check ran now (saved settings):</strong></p>
            <p>Galley reminders: <strong>{preview.galley.reminders}</strong> · Galley proofs approved automatically: <strong>{preview.galley.approved}</strong></p>
            <p>Inactive articles to warn: <strong>{preview.inactive.wouldWarn}</strong> · To reject now: <strong>{preview.inactive.rejected}</strong></p>
            {(preview.galley.items.length > 0 || preview.inactive.items.length > 0) && (
              <p className="text-xs text-muted-foreground break-words">
                {[...preview.galley.items, ...preview.inactive.items].slice(0, 30).map((i) => `${i.reference} (${i.action})`).join(', ')}
                {preview.galley.items.length + preview.inactive.items.length > 30 ? '…' : ''}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending} className="flex-1">
            <Save className="w-4 h-4 mr-2" />
            {save.isPending ? 'Saving...' : 'Save Deadline Automation'}
          </Button>
          <Button variant="outline" onClick={() => runPreview.mutate()} disabled={runPreview.isPending}>
            <Eye className="w-4 h-4 mr-2" />
            {runPreview.isPending ? 'Checking…' : 'Preview (nothing is sent)'}
          </Button>
        </div>
      </div>
    </GlassCard>
  );
}
