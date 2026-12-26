import React from 'react';
import { format } from 'date-fns';
import { CalendarClock } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

/** Authors may move the galley deadline up to this many days after the proof was sent. */
export const GALLEY_MAX_EXTENSION_DAYS = 9;

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Selectable range for a new deadline: after the current deadline day, within the cap. */
export function galleyExtensionRange(sentAt: string | null | undefined, deadline: string, now: Date = new Date()) {
  const from = dayStart(new Date(Math.max(new Date(deadline).getTime(), now.getTime())));
  from.setDate(from.getDate() + 1);
  const to = dayStart(new Date(sentAt || now));
  to.setDate(to.getDate() + GALLEY_MAX_EXTENSION_DAYS);
  return { from, to, possible: from.getTime() <= to.getTime() };
}

interface Props {
  articleId: string;
  sentAt?: string | null;
  deadline: string;
  extended?: boolean;
}

export function GalleyDeadlineExtender({ articleId, sentAt, deadline, extended }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState<Date | undefined>();
  const [saving, setSaving] = React.useState(false);
  const range = galleyExtensionRange(sentAt, deadline);

  if (!range.possible) {
    return extended ? (
      <p className="text-xs text-muted-foreground">You extended this deadline. One reminder will be sent on the last date.</p>
    ) : null;
  }

  const save = async () => {
    if (!date) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('extend_galley_deadline' as any, {
        p_article_id: articleId,
        p_date: format(date, 'yyyy-MM-dd'),
      });
      if (error) throw error;
      toast.success(`Deadline extended to ${format(date, 'PPP')}. We will remind you once, on that date.`);
      setOpen(false);
      await queryClient.invalidateQueries();
    } catch (err: any) {
      toast.error('Could not extend the deadline: ' + (err?.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarClock className="w-4 h-4 mr-2" /> Need more time? Extend deadline
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-primary" /> Extend galley proof deadline
            </DialogTitle>
            <DialogDescription>
              Pick the new last date to approve the proof or send corrections. After extending, you will get
              one reminder on that date. If no response is received by then, the galley proof is considered
              approved and the article is published as it is. The latest date available is {format(range.to, 'PPP')}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-center">
            <Calendar
              mode="single"
              selected={date}
              onSelect={setDate}
              defaultMonth={range.from}
              fromDate={range.from}
              toDate={range.to}
              disabled={{ before: range.from, after: range.to }}
              className={cn('p-3 pointer-events-auto')}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>Close</Button>
            <Button onClick={save} disabled={saving || !date} className="gradient-primary">
              {saving ? 'Saving…' : 'Confirm new deadline'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
