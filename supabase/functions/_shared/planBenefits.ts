// Pro plan article benefits (shared by the browser Cart and server pricing).
// - Articles of up to 4 pages: 4 per subscription month are published free;
//   the author pays only the DOI fee.
// - Articles of more than 4 pages: every 4th one is free.

export const PLAN_SHORT_MAX_PAGES = 4;
export const PLAN_SHORT_FREE_PER_MONTH = 4;
export const PLAN_LONG_CYCLE = 4;

export type PlanBenefitKind = "short_free" | "long_paid" | "long_free";

export interface PlanBenefitState {
  /** Free short articles already used in the current subscription month. */
  shortFreeUsed: number;
  /** Longer articles already counted (paid or free) under the plan. */
  longCount: number;
}

/** The page count the fee is based on: the largest known count. Unknown → null. */
export function feePageCount(a: {
  page_count?: number | null;
  author_declared_page_count?: number | null;
  detected_page_count?: number | null;
}): number | null {
  const counts = [a.page_count, a.author_declared_page_count, a.detected_page_count]
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0);
  return counts.length ? Math.max(...counts) : null;
}

/**
 * Page count for plan benefits: needs the server-measured count (authors cannot
 * write it) and is never lower than any other known count. Unknown → null.
 */
export function planPageCount(a: {
  server_page_count?: number | null;
  page_count?: number | null;
  author_declared_page_count?: number | null;
  detected_page_count?: number | null;
}): number | null {
  const server = Number(a.server_page_count);
  if (!(Number.isFinite(server) && server > 0)) return null;
  return Math.max(server, feePageCount(a) ?? 0);
}

/**
 * Decide the plan benefit for the next article and advance the running state.
 * Unknown page counts are treated as longer articles (never free as "short").
 * A short article beyond the monthly allowance is charged normally (null).
 */
export function nextPlanBenefit(pages: number | null, state: PlanBenefitState): PlanBenefitKind | null {
  if (pages !== null && pages <= PLAN_SHORT_MAX_PAGES) {
    if (state.shortFreeUsed >= PLAN_SHORT_FREE_PER_MONTH) return null;
    state.shortFreeUsed += 1;
    return "short_free";
  }
  const free = state.longCount % PLAN_LONG_CYCLE === PLAN_LONG_CYCLE - 1;
  state.longCount += 1;
  return free ? "long_free" : "long_paid";
}

export const isFreeBenefit = (kind: PlanBenefitKind | null) => kind === "short_free" || kind === "long_free";

/** Start of the current subscription month: the latest monthly anniversary of the start date. */
export function subscriptionPeriodStart(startsAt: string | Date, now: Date = new Date()): Date {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime()) || start > now) return new Date(now.getFullYear(), now.getMonth(), 1);
  let months = (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + (now.getUTCMonth() - start.getUTCMonth());
  const at = (m: number) => {
    const d = new Date(start);
    d.setUTCMonth(start.getUTCMonth() + m);
    return d;
  };
  if (at(months) > now) months -= 1;
  return at(Math.max(0, months));
}

/** Benefit counters from the author's recorded plan benefits. */
export function planBenefitState(
  rows: { kind: string; created_at: string }[],
  periodStart: Date,
): PlanBenefitState {
  return {
    shortFreeUsed: rows.filter((r) => r.kind === "short_free" && new Date(r.created_at) >= periodStart).length,
    longCount: rows.filter((r) => r.kind === "long_paid" || r.kind === "long_free").length,
  };
}
