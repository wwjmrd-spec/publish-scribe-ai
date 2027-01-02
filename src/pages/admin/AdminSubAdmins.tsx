import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { GlassCard } from '@/components/layout/GlassCard';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ShieldCheck, Plus, Pencil, Trash2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { ADMIN_TABS, firstAllowedAdminPath } from '@/lib/adminAccess';

interface SubAdmin {
  user_id: string;
  full_name: string;
  email: string;
  allowed_tabs: string[];
  can_edit: boolean;
}

interface FormState {
  userId: string | null;
  email: string;
  fullName: string;
  tabs: string[];
  canEdit: boolean;
}

const emptyForm: FormState = { userId: null, email: '', fullName: '', tabs: [], canEdit: false };

async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('manage-sub-admin', { body });
  if (error) {
    let message = 'The request failed. Please try again.';
    if ('context' in error && error.context instanceof Response) {
      try { message = (await error.context.json()).error || message; } catch { /* keep default */ }
    }
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export default function AdminSubAdmins() {
  const { adminAccess } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<FormState | null>(null);
  const [removing, setRemoving] = useState<SubAdmin | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  const isSubAdmin = adminAccess?.isSubAdmin === true;

  const { data: subAdmins, isLoading, error } = useQuery({
    queryKey: ['sub-admins'],
    enabled: !isSubAdmin,
    queryFn: async () => ((await call({ action: 'list' })).sub_admins ?? []) as SubAdmin[],
  });

  const save = useMutation({
    mutationFn: (f: FormState) => call({
      action: 'save',
      email: f.email.trim(),
      full_name: f.fullName.trim() || undefined,
      allowed_tabs: f.tabs,
      can_edit: f.canEdit,
    }),
    onSuccess: (data, f) => {
      queryClient.invalidateQueries({ queryKey: ['sub-admins'] });
      setForm(null);
      if (data?.temp_password) setCreated({ email: f.email.trim(), password: data.temp_password });
      else toast.success('Sub admin saved');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (userId: string) => call({ action: 'remove', user_id: userId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sub-admins'] });
      setRemoving(null);
      toast.success('Sub admin removed. The account is a normal author again.');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isSubAdmin) return <Navigate to={firstAllowedAdminPath(adminAccess)} replace />;

  const toggleTab = (key: string, on: boolean) =>
    setForm((f) => f && { ...f, tabs: on ? [...new Set([...f.tabs, key])] : f.tabs.filter((t) => t !== key) });

  const labelFor = (key: string) => ADMIN_TABS.find((t) => t.key === key)?.label ?? key;

  return (
    <DashboardLayout type="admin">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold mb-2 flex items-center gap-2">
            <ShieldCheck className="w-7 h-7 text-primary" /> Sub Admins
          </h1>
          <p className="text-muted-foreground">Give staff access to chosen admin tabs, with or without permission to make changes.</p>
        </div>
        <Button onClick={() => setForm(emptyForm)}><Plus className="w-4 h-4 mr-2" />Add Sub Admin</Button>
      </div>

      <GlassCard>
        {isLoading ? (
          <div className="flex justify-center py-12"><GlassSpinner size="lg" /></div>
        ) : error ? (
          <p className="py-8 text-center text-destructive">{(error as Error).message}</p>
        ) : !subAdmins?.length ? (
          <p className="py-12 text-center text-muted-foreground">No sub admins yet.</p>
        ) : (
          <ul className="divide-y divide-border/40">
            {subAdmins.map((s) => (
              <li key={s.user_id} className="py-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.full_name || '—'}</p>
                  <p className="text-sm text-muted-foreground">{s.email}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge variant="outline" className={s.can_edit ? 'border-emerald-500/30 text-emerald-400' : 'border-amber-500/30 text-amber-300'}>
                      {s.can_edit ? 'Can make changes' : 'View only'}
                    </Badge>
                    {s.allowed_tabs.length === 0 && <Badge variant="outline">No tabs</Badge>}
                    {s.allowed_tabs.map((t) => <Badge key={t} variant="secondary">{labelFor(t)}</Badge>)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline" size="sm"
                    onClick={() => setForm({ userId: s.user_id, email: s.email, fullName: s.full_name, tabs: s.allowed_tabs, canEdit: s.can_edit })}
                  >
                    <Pencil className="w-4 h-4 mr-1" />Edit
                  </Button>
                  <Button variant="outline" size="sm" className="text-destructive" onClick={() => setRemoving(s)}>
                    <Trash2 className="w-4 h-4 mr-1" />Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </GlassCard>

      <Dialog open={!!form} onOpenChange={(open) => !open && setForm(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form?.userId ? 'Edit Sub Admin' : 'Add Sub Admin'}</DialogTitle>
            <DialogDescription>
              {form?.userId
                ? 'Change which tabs this person can open.'
                : 'Use the email of an existing account, or a new email with a name to create the account.'}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form
              className="space-y-4"
              onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="sub-admin-email">Email</Label>
                  <Input
                    id="sub-admin-email" type="email" required maxLength={255}
                    value={form.email} disabled={!!form.userId}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                {!form.userId && (
                  <div>
                    <Label htmlFor="sub-admin-name">Name (only for a new account)</Label>
                    <Input
                      id="sub-admin-name" maxLength={100}
                      value={form.fullName}
                      onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center justify-between gap-3 rounded-lg border border-border/50 p-3 cursor-pointer">
                <span>
                  <span className="block font-medium">Can make changes</span>
                  <span className="block text-sm text-muted-foreground">Off = view only: this person can open the tabs but cannot save anything.</span>
                </span>
                <Switch checked={form.canEdit} onCheckedChange={(v) => setForm({ ...form, canEdit: v })} />
              </label>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <Label>Tabs this person can open ({form.tabs.length})</Label>
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, tabs: ADMIN_TABS.map((t) => t.key) })}>Select all</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, tabs: [] })}>Clear</Button>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {ADMIN_TABS.map((tab) => (
                    <label key={tab.key} className="flex items-center gap-2 rounded-md border border-border/40 px-3 py-2 text-sm cursor-pointer">
                      <Checkbox checked={form.tabs.includes(tab.key)} onCheckedChange={(v) => toggleTab(tab.key, v === true)} />
                      {tab.label}
                    </label>
                  ))}
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Cancel</Button>
                <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!created} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sub admin account created</DialogTitle>
            <DialogDescription>
              Give these sign-in details to the sub admin. The password is shown only once; they must set their own at first login.
            </DialogDescription>
          </DialogHeader>
          {created && (
            <div className="space-y-2 rounded-lg border border-border/50 p-3 text-sm">
              <p><span className="text-muted-foreground">Email:</span> {created.email}</p>
              <p className="flex items-center gap-2">
                <span className="text-muted-foreground">Temporary password:</span>
                <code className="font-mono">{created.password}</code>
                <Button
                  type="button" variant="ghost" size="icon" aria-label="Copy password"
                  onClick={() => navigator.clipboard.writeText(created.password).then(() => toast.success('Copied'))}
                >
                  <Copy className="w-4 h-4" />
                </Button>
              </p>
            </div>
          )}
          <DialogFooter><Button onClick={() => setCreated(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove sub admin?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.email} loses all admin access and becomes a normal author account. The account itself is not deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); if (removing) remove.mutate(removing.user_id); }}
              disabled={remove.isPending}
            >
              {remove.isPending ? 'Removing…' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
