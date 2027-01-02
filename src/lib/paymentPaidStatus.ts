// Decides whether a Payment Activity row ended in a successful payment,
// without exposing any amount.

export interface ActivityRow {
  user_id: string;
  event_type: string;
  product_type?: string | null;
  article_id?: string | null;
  created_at: string;
}

export interface SuccessfulPayment {
  user_id: string;
  article_ids?: string[] | null;
  payment_items?: unknown;
  created_at?: string | null;
}

export type PaidStatus = 'paid' | 'not_paid' | 'n/a';

const items = (p: SuccessfulPayment): { type?: string; articleId?: string }[] =>
  Array.isArray(p.payment_items) ? (p.payment_items as any[]) : [];

/** `payments` must contain successful payments only. */
export function paidStatusFor(activity: ActivityRow, payments: SuccessfulPayment[]): PaidStatus {
  if (activity.event_type === 'cart_visit') return 'n/a';
  const mine = payments.filter((p) => p.user_id === activity.user_id);
  if (activity.article_id) {
    const paid = mine.some(
      (p) => (p.article_ids ?? []).includes(activity.article_id!) || items(p).some((i) => i.articleId === activity.article_id),
    );
    return paid ? 'paid' : 'not_paid';
  }
  // No article on the row (plan, DOI, report…): a successful payment for the
  // same product made from shortly before the click onwards.
  const clickedAt = new Date(activity.created_at).getTime() - 10 * 60_000;
  const paid = mine.some((p) => {
    if (!p.created_at || new Date(p.created_at).getTime() < clickedAt) return false;
    const list = items(p);
    return !activity.product_type || list.length === 0 || list.some((i) => i.type === activity.product_type);
  });
  return paid ? 'paid' : 'not_paid';
}
