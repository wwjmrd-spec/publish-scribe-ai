import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { priceCart } from "./pricing.ts";

const fees = {
  indian_fee: 1199, indian_fast_track_fee: 500, indian_doi_fee: 500,
  international_fee: 29, international_fast_track_fee: 10, international_doi_fee: 10,
};

// Minimal stand-in for the database client: only the fee lookup is needed for
// a Fast Track cart, which has no article yet.
const sb = {
  from: () => ({ select: () => ({ limit: () => ({ maybeSingle: async () => ({ data: fees }) }) }) }),
};

const fastTrack = [{ type: "article_fee" }, { type: "fast_track_fee" }, { type: "doi" }];

Deno.test("Fast Track with DOI totals Rs 2199 for Indian authors", async () => {
  const r = await priceCart(sb, "u", fastTrack, "INR");
  assertEquals(r.finalAmount, 2199);
});

Deno.test("Fast Track with DOI totals $49 for international authors", async () => {
  const r = await priceCart(sb, "u", fastTrack, "USD");
  assertEquals(r.finalAmount, 49);
});

Deno.test("Fast Track without DOI totals Rs 1699", async () => {
  const r = await priceCart(sb, "u", fastTrack.slice(0, 2), "INR");
  assertEquals(r.finalAmount, 1699);
});

Deno.test("A DOI fee without an article is rejected outside Fast Track", async () => {
  await assertRejects(() => priceCart(sb, "u", [{ type: "doi" }], "INR"), Error, "Invalid DOI item");
});

// ---- Pro plan article benefits -------------------------------------------
// A chainable stand-in: every filter returns the builder; maybeSingle() gives
// the table's single row and awaiting the builder gives its list.
function planDb(opts: { article: Record<string, unknown>; benefits: { kind: string; created_at: string }[]; pro?: boolean; payments?: unknown[] }) {
  const single: Record<string, unknown> = {
    publication_fees: fees,
    user_subscriptions: opts.pro === false ? null : { starts_at: "2026-12-01T00:00:00Z", expires_at: "2999-01-01T00:00:00Z" },
    articles: { id: ART, author_id: "u", status: "pending_fee", doi_paid: false, ...opts.article },
  };
  const list: Record<string, unknown> = { plan_article_benefits: opts.benefits, payments: opts.payments ?? [] };
  return {
    from: (table: string) => {
      const b: any = {};
      for (const m of ["select", "eq", "in", "order", "limit", "ilike", "gte", "contains", "update"]) b[m] = () => b;
      b.maybeSingle = async () => ({ data: single[table] ?? null });
      b.then = (resolve: (v: unknown) => void) => resolve({ data: list[table] ?? [] });
      return b;
    },
  };
}
const ART = "11111111-1111-1111-1111-111111111111";
const longUsed = (n: number) => Array.from({ length: n }, () => ({ kind: "long_paid", created_at: "2026-11-01T00:00:00Z" }));

Deno.test("Pro: a 4-page article is free and only the Rs 500 DOI fee is charged", async () => {
  const r = await priceCart(planDb({ article: { server_page_count: 4 }, benefits: [] }), "u",
    [{ type: "article_fee", articleId: ART }, { type: "doi", articleId: ART }], "INR");
  assertEquals(r.finalAmount, 500);
  assertEquals(r.paymentItems[0], { type: "article_fee", articleId: ART, plan_benefit: "short_free", amount: 0 });
});

Deno.test("Pro: a free short article needs its DOI fee", async () => {
  await assertRejects(() => priceCart(planDb({ article: { server_page_count: 2 }, benefits: [] }), "u",
    [{ type: "article_fee", articleId: ART }], "INR"), Error, "only the DOI fee is paid");
});

Deno.test("Pro: the 5th short article in a month is charged the normal fee", async () => {
  const used = Array.from({ length: 4 }, () => ({ kind: "short_free", created_at: "2026-12-05T00:00:00Z" }));
  const r = await priceCart(planDb({ article: { server_page_count: 3 }, benefits: used }), "u", [{ type: "article_fee", articleId: ART }], "INR");
  assertEquals(r.finalAmount, 1199);
});

Deno.test("Pro: longer articles pay the fee until the 4th, which is free", async () => {
  const third = await priceCart(planDb({ article: { server_page_count: 9 }, benefits: longUsed(2) }), "u", [{ type: "article_fee", articleId: ART }], "USD");
  assertEquals(third.finalAmount, 29);
  assertEquals(third.paymentItems[0].plan_benefit, "long_paid");
  const fourth = await priceCart(planDb({ article: { server_page_count: 9 }, benefits: longUsed(3) }), "u",
    [{ type: "article_fee", articleId: ART }], "USD", null, { allowZeroTotal: true });
  assertEquals(fourth.finalAmount, 0);
  assertEquals(fourth.paymentItems[0].plan_benefit, "long_free");
  await assertRejects(() => priceCart(planDb({ article: { server_page_count: 9 }, benefits: longUsed(3) }), "u",
    [{ type: "article_fee", articleId: ART }], "USD"), Error, "Nothing to pay");
});

Deno.test("Without the Pro plan a short article pays the normal fee", async () => {
  const r = await priceCart(planDb({ article: { server_page_count: 2 }, benefits: [], pro: false }), "u", [{ type: "article_fee", articleId: ART }], "INR");
  assertEquals(r.finalAmount, 1199);
});

Deno.test("Pro: page counts the author can edit never make a long article free", async () => {
  // No server-measured count and none can be measured: priced as a longer article.
  const r = await priceCart(planDb({ article: { page_count: 2, author_declared_page_count: 2, detected_page_count: 2 }, benefits: [] }), "u",
    [{ type: "article_fee", articleId: ART }], "INR", null, { countPages: async () => null });
  assertEquals(r.finalAmount, 1199);
  // The server count wins when the author's own numbers are lower.
  const r2 = await priceCart(planDb({ article: { page_count: 2 }, benefits: [] }), "u",
    [{ type: "article_fee", articleId: ART }], "INR", null, { countPages: async () => 9 });
  assertEquals(r2.paymentItems[0].plan_benefit, "long_paid");
});

Deno.test("Pro: free articles held by another open order are not granted twice", async () => {
  const other = (id: string) => ({ type: "article_fee", articleId: id, plan_benefit: "long_paid", amount: 29 });
  const open = [{ payment_status: "pending", created_at: new Date().toISOString(), payment_items: [other("a"), other("b"), { ...other("c"), plan_benefit: "long_free" }] }];
  // Two long articles are recorded and an open order holds three more, including the free 4th.
  const r = await priceCart(planDb({ article: { server_page_count: 9 }, benefits: longUsed(1), payments: open }), "u",
    [{ type: "article_fee", articleId: ART }], "USD");
  assertEquals(r.paymentItems[0].plan_benefit, "long_paid");
  assertEquals(r.finalAmount, 29);
});
