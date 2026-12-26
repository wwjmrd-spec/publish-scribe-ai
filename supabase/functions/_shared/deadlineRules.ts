// Pure decision rules for the hourly deadline automation (shared with tests).

export const INACTIVE_STATUSES = [
  "pending_fee", "manuscript_accepted", "failed_payment", "free", "revision_requested",
] as const;

export const INACTIVE_STATUS_LABEL: Record<string, string> = {
  pending_fee: "Fee Pending",
  manuscript_accepted: "Manuscript Accepted (fee pending)",
  failed_payment: "Payment Failed",
  free: "Accepted (DOI fee pending)",
  revision_requested: "Revision Requested",
};

export interface DeadlinePolicy {
  inactiveEnabled: boolean;
  galleyEnabled: boolean;
  months: number;
  graceDays: number;
}

export const DEFAULT_DEADLINE_POLICY: DeadlinePolicy = {
  inactiveEnabled: false, galleyEnabled: true, months: 2, graceDays: 2,
};

export function parseDeadlinePolicy(raw: unknown): DeadlinePolicy {
  let v: any = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { v = null; } }
  const int = (n: unknown, fallback: number, min: number, max: number) => {
    const x = Math.round(Number(n));
    return Number.isFinite(x) && x >= min && x <= max ? x : fallback;
  };
  return {
    inactiveEnabled: v?.inactiveEnabled === true,
    galleyEnabled: v?.galleyEnabled !== false,
    months: int(v?.months, 2, 1, 24),
    graceDays: int(v?.graceDays, 2, 1, 30),
  };
}

const DAY = 24 * 60 * 60 * 1000;

export interface InactiveArticle {
  status: string;
  submission_date?: string | null;
  created_at?: string | null;
  inactivity_warning_sent_at?: string | null;
  inactivity_warning_status?: string | null;
  fee_promise_date?: string | null;
  automation_paused?: boolean | null;
  doi_paid?: boolean | null;
}

/** True while the article is still waiting on the author in a stage that can expire. */
function awaitingAuthor(a: InactiveArticle): boolean {
  if (!(INACTIVE_STATUSES as readonly string[]).includes(a.status)) return false;
  // A free article whose DOI fee is paid is waiting on the journal, not the author.
  if (a.status === "free" && a.doi_paid) return false;
  return true;
}

function hasFuturePromise(a: InactiveArticle, now: Date): boolean {
  if (!a.fee_promise_date) return false;
  return new Date(`${a.fee_promise_date}T23:59:59Z`).getTime() >= now.getTime();
}

/**
 * warn   → send the 2-day warning
 * reject → no response within the grace period: mark Rejected
 * clear  → the author responded (stage changed): forget the warning
 */
export function inactivityAction(
  a: InactiveArticle, now: Date, policy: Pick<DeadlinePolicy, "months" | "graceDays">,
): "warn" | "reject" | "clear" | "none" {
  if (a.inactivity_warning_sent_at) {
    if (!awaitingAuthor(a) || a.status !== a.inactivity_warning_status) return "clear";
    if (a.automation_paused || hasFuturePromise(a, now)) return "none";
    const sent = new Date(a.inactivity_warning_sent_at).getTime();
    return now.getTime() - sent >= policy.graceDays * DAY ? "reject" : "none";
  }
  if (!awaitingAuthor(a) || a.automation_paused || hasFuturePromise(a, now)) return "none";
  const submitted = new Date(a.submission_date || a.created_at || "").getTime();
  if (!Number.isFinite(submitted)) return "none";
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - policy.months);
  return submitted <= cutoff.getTime() ? "warn" : "none";
}

export interface GalleyArticle {
  galley_proof_deadline?: string | null;
  galley_proof_sent_at?: string | null;
  galley_last_reminder_at?: string | null;
  galley_deadline_extended_at?: string | null;
}

/**
 * approve → deadline reached without a response: the proof counts as approved
 * remind  → daily reminder (or, after an extension, the single last-day reminder)
 */
export function galleyAction(a: GalleyArticle, now: Date): "approve" | "remind" | "none" {
  if (!a.galley_proof_deadline) return "none";
  const deadline = new Date(a.galley_proof_deadline).getTime();
  if (!Number.isFinite(deadline)) return "none";
  const t = now.getTime();
  if (t >= deadline) return "approve";
  const last = a.galley_last_reminder_at ? new Date(a.galley_last_reminder_at).getTime() : null;
  if (a.galley_deadline_extended_at) {
    // Extended by the author: one reminder only, on the last date.
    if (deadline - t > DAY) return "none";
    return last !== null && last >= deadline - DAY ? "none" : "remind";
  }
  const since = last ?? (a.galley_proof_sent_at ? new Date(a.galley_proof_sent_at).getTime() : t);
  return t - since >= DAY ? "remind" : "none";
}
