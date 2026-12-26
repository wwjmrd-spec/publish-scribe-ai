// Publishes an article free under the Pro plan when nothing is left to pay
// (every 4th longer article, or a short article whose DOI fee is already paid).
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { priceCart } from "../_shared/pricing.ts";
import { PLAN_LONG_CYCLE, PLAN_SHORT_FREE_PER_MONTH, subscriptionPeriodStart } from "../_shared/planBenefits.ts";

const Body = z.object({
  articleIds: z.array(z.string().uuid()).min(1).max(20),
  currency: z.enum(["INR", "USD", "USDT"]).default("INR"),
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Unauthorized" }, 401);
    const sb = createClient(supabaseUrl, serviceKey);
    const { data: userData, error: userError } = await sb.auth.getUser(token);
    const userId = userData?.user?.id;
    if (userError || !userId) return json({ error: "Unauthorized" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400);
    const { articleIds, currency } = parsed.data;

    let priced;
    try {
      priced = await priceCart(sb, userId, articleIds.map((id) => ({ type: "article_fee", articleId: id })), currency, null, { allowZeroTotal: true });
    } catch (e) {
      return json({ error: (e as Error).message }, 400);
    }
    const allFree = priced.items.every((i) => i.price === 0 && (i.plan_benefit === "short_free" || i.plan_benefit === "long_free"));
    if (priced.finalAmount !== 0 || !allFree) {
      return json({ error: "These articles are not free under your plan. Please pay from the cart." }, 400);
    }

    const { data: payment, error: payErr } = await sb.from("payments").insert({
      user_id: userId,
      article_ids: priced.articleIds,
      amount: 0,
      final_amount: 0,
      discount_amount: 0,
      currency,
      payment_gateway: "manual",
      payment_status: "success",
      transaction_id: `PLAN-${crypto.randomUUID()}`,
      discount_code: "PRO_PLAN_FREE_ARTICLE",
      payment_items: priced.paymentItems,
    }).select("id").single();
    if (payErr) throw payErr;

    // Re-count after recording: two claims made at the same moment must not
    // both keep a free article. This removes only the rows this call created.
    const { data: sub } = await sb.from("user_subscriptions").select("starts_at")
      .eq("user_id", userId).eq("is_active", true).eq("plan_type", "pro")
      .order("starts_at", { ascending: false }).limit(1).maybeSingle();
    const { data: recorded } = await sb.from("plan_article_benefits").select("kind, created_at").eq("user_id", userId);
    const rows = recorded || [];
    const periodStart = subscriptionPeriodStart(sub?.starts_at ?? new Date());
    const shortUsed = rows.filter((r: any) => r.kind === "short_free" && new Date(r.created_at) >= periodStart).length;
    const longAll = rows.filter((r: any) => r.kind === "long_paid" || r.kind === "long_free").length;
    const longFree = rows.filter((r: any) => r.kind === "long_free").length;
    if (shortUsed > PLAN_SHORT_FREE_PER_MONTH || longFree > Math.floor(longAll / PLAN_LONG_CYCLE)) {
      await sb.from("plan_article_benefits").delete().eq("payment_id", payment.id);
      await sb.from("payments").delete().eq("id", payment.id);
      return json({ error: "Your plan allowance changed while this was processed. Please try again." }, 409);
    }

    const { data: updated, error: upErr } = await sb.from("articles").update({ status: "paid" })
      .in("id", priced.articleIds).eq("author_id", userId).select("id, title");
    if (upErr) throw upErr;

    await sb.from("notifications").insert({
      user_id: userId,
      title: "Published Free With Your Pro Plan 🎉",
      message: `${(updated || []).length} article(s) were accepted for publication free of charge under your Pro plan.`,
      type: "success", link: "/author/articles",
    });

    const startFormatting = async () => {
      for (const id of priced.articleIds) {
        try {
          await fetch(`${supabaseUrl}/functions/v1/format-article`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
            body: JSON.stringify({ articleId: id }),
          });
        } catch (e) { console.error("format start failed", id, (e as Error)?.message); }
      }
    };
    // deno-lint-ignore no-explicit-any
    const rt: any = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(startFormatting()); else void startFormatting();

    return json({ success: true, paymentId: payment.id, articles: (updated || []).length });
  } catch (e) {
    console.error("claim-plan-article failed:", (e as Error)?.message || e);
    return json({ error: (e as Error)?.message || "Could not publish with your plan" }, 500);
  }
});
