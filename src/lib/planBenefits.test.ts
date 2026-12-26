import { describe, expect, it } from 'vitest';
import {
  feePageCount, isFreeBenefit, nextPlanBenefit, planBenefitState, subscriptionPeriodStart,
} from '../../supabase/functions/_shared/planBenefits';

describe('Pro plan article benefits', () => {
  it('publishes 4 short articles (up to 4 pages) free per month, then charges the 5th', () => {
    const state = { shortFreeUsed: 0, longCount: 0 };
    expect([4, 1, 3, 2].map((p) => nextPlanBenefit(p, state))).toEqual(['short_free', 'short_free', 'short_free', 'short_free']);
    expect(nextPlanBenefit(4, state)).toBeNull();
  });

  it('makes every 4th article of more than 4 pages free', () => {
    const state = { shortFreeUsed: 0, longCount: 0 };
    const kinds = Array.from({ length: 8 }, () => nextPlanBenefit(5, state));
    expect(kinds).toEqual(['long_paid', 'long_paid', 'long_paid', 'long_free', 'long_paid', 'long_paid', 'long_paid', 'long_free']);
    expect(kinds.map(isFreeBenefit)).toEqual([false, false, false, true, false, false, false, true]);
  });

  it('never treats an unknown page count as a free short article', () => {
    expect(nextPlanBenefit(null, { shortFreeUsed: 0, longCount: 0 })).toBe('long_paid');
  });

  it('bases the fee page count on the largest known count', () => {
    expect(feePageCount({ page_count: 3, author_declared_page_count: 4, detected_page_count: 6 })).toBe(6);
    expect(feePageCount({ page_count: null })).toBeNull();
  });

  it('resets the free short articles each subscription month but keeps the longer-article count', () => {
    const now = new Date('2026-12-26T10:00:00Z');
    const start = subscriptionPeriodStart('2026-10-20T00:00:00Z', now);
    expect(start.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    const state = planBenefitState([
      { kind: 'short_free', created_at: '2026-12-01T00:00:00Z' },
      { kind: 'short_free', created_at: '2026-12-22T00:00:00Z' },
      { kind: 'long_paid', created_at: '2026-10-25T00:00:00Z' },
      { kind: 'long_free', created_at: '2026-11-25T00:00:00Z' },
    ], start);
    expect(state).toEqual({ shortFreeUsed: 1, longCount: 2 });
  });
});
