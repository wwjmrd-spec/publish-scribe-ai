import { describe, expect, it } from 'vitest';
import { paidStatusFor } from './paymentPaidStatus';

const click = { user_id: 'u1', event_type: 'pay_clicked', product_type: 'article_fee', article_id: 'a1', created_at: '2027-01-01T10:00:00Z' };

describe('Payment Activity paid status', () => {
  it('is paid when a successful payment includes the article', () => {
    expect(paidStatusFor(click, [{ user_id: 'u1', article_ids: ['a1'], created_at: '2027-01-01T10:01:00Z' }])).toBe('paid');
    expect(paidStatusFor(click, [{ user_id: 'u1', article_ids: [], payment_items: [{ type: 'doi', articleId: 'a1' }] }])).toBe('paid');
  });

  it('is not paid without a successful payment for that article or by another user', () => {
    expect(paidStatusFor(click, [])).toBe('not_paid');
    expect(paidStatusFor(click, [{ user_id: 'u1', article_ids: ['a2'] }])).toBe('not_paid');
    expect(paidStatusFor(click, [{ user_id: 'u2', article_ids: ['a1'] }])).toBe('not_paid');
  });

  it('matches plan payments by product and time', () => {
    const plan = { user_id: 'u1', event_type: 'pay_clicked', product_type: 'pro_subscription', article_id: null, created_at: '2027-01-01T10:00:00Z' };
    const paid = { user_id: 'u1', payment_items: [{ type: 'pro_subscription', amount: 250 }], created_at: '2027-01-01T10:02:00Z' };
    expect(paidStatusFor(plan, [paid])).toBe('paid');
    expect(paidStatusFor(plan, [{ ...paid, created_at: '2026-12-01T10:00:00Z' }])).toBe('not_paid');
    expect(paidStatusFor(plan, [{ ...paid, payment_items: [{ type: 'doi' }] }])).toBe('not_paid');
  });

  it('shows nothing for a cart visit', () => {
    expect(paidStatusFor({ ...click, event_type: 'cart_visit', article_id: null }, [])).toBe('n/a');
  });
});
