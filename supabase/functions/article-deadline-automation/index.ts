// Hourly automation:
// 1. Galley proofs: daily reminder until the deadline, then automatic approval.
// 2. Inactive articles: warning after N months, automatic rejection after the
//    grace period without a response (the record is kept, never deleted).
// Admins may call it with { dryRun: true } to preview what a run would do.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { authorizeCaller, unauthorized } from "../_shared/callerAuth.ts";
import { escapeEmailHtml, wrapGlassEmail, EMAIL_THEME } from "../_shared/glassEmail.ts";
import {
  galleyAction, inactivityAction, parseDeadlinePolicy,
  INACTIVE_STATUSES, INACTIVE_STATUS_LABEL,
} from "../_shared/deadlineRules.ts";

const SITE = "https://wwjmrdai.online";
const MAX_WARNINGS_PER_RUN = 40;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const fmtDate = (d: Date) =>
  d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " IST";

function emailHtml(title: string, name: string, paragraphs: string[], button?: { href: string; label: string }) {
  const t = EMAIL_THEME;
  const body = `<h1 style="font-size:22px;margin:0 0 20px;color:${t.text};">${escapeEmailHtml(title)}</h1>
<p style="margin:12px 0;color:${t.muted};">Dear ${escapeEmailHtml(name)},</p>
${paragraphs.map((p) => `<p style="margin:12px 0;color:${t.muted};">${p}</p>`).join("")}
${button ? `<p style="margin-top:24px"><a href="${button.href}" style="display:inline-block;padding:12px 24px;background:${t.accent};color:${t.background};border-radius:8px;text-decoration:none;font-weight:600">${escapeEmailHtml(button.label)}</a></p>` : ""}
<p style="margin:24px 0 0;color:${t.muted};">Regards,<br/>Editorial Office, WWJMRD</p>`;
  return wrapGlassEmail(title, body);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(supabaseUrl, serviceKey);
    const caller = await authorizeCaller(req, sb, { allowCron: true });
    if (!caller) return unauthorized(corsHeaders);

    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dryRun === true;

    const { data: settingRow } = await sb.from("admin_settings").select("setting_value")
      .eq("setting_key", "deadline_automation").maybeSingle();
    const policy = parseDeadlinePolicy(settingRow?.setting_value);
    const now = new Date();

    const sendEmail = async (to: string, subject: string, html: string, meta: Record<string, unknown>) => {
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/send-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
          body: JSON.stringify({ to, template: "custom", subject, html, data: meta }),
        });
        if (!res.ok) console.error("send-email failed", res.status, (await res.text()).slice(0, 200));
        return res.ok;
      } catch (e) {
        console.error("send-email threw", (e as Error)?.message);
        return false;
      }
    };
    const notify = (userId: string, title: string, message: string, type: string, link = "/author/articles") =>
      sb.from("notifications").insert({ user_id: userId, title, message, type, link });
    const authorOf = (a: any) => {
      const p = Array.isArray(a.profiles) ? a.profiles[0] : a.profiles;
      return { name: a.author_name || p?.full_name || "Author", email: a.author_email || p?.email || null };
    };

    const result = {
      policy, dryRun,
      galley: { reminders: 0, approved: 0, items: [] as any[] },
      inactive: { warned: 0, rejected: 0, cleared: 0, wouldWarn: 0, items: [] as any[] },
    };

    // ---------------------------------------------------------------- Galley
    if (policy.galleyEnabled || dryRun) {
      const { data: proofs, error } = await sb.from("articles")
        .select("id, title, reference_number, author_id, author_name, author_email, galley_proof_deadline, galley_proof_sent_at, galley_last_reminder_at, galley_deadline_extended_at, profiles:author_id(full_name,email)")
        .eq("status", "galley_proof_sent").eq("galley_proof_status", "sent").eq("automation_paused", false)
        .not("galley_proof_deadline", "is", null).order("galley_proof_deadline").limit(200);
      if (error) throw error;

      for (const a of proofs || []) {
        const action = galleyAction(a as any, now);
        if (action === "none") continue;
        const { name, email } = authorOf(a);
        const deadline = new Date((a as any).galley_proof_deadline);
        result.galley.items.push({ reference: a.reference_number, action, deadline: deadline.toISOString() });
        if (action === "remind") result.galley.reminders++; else result.galley.approved++;
        if (dryRun || !policy.galleyEnabled) continue;

        if (action === "remind") {
          // Stamp first so an overlapping run cannot send a second reminder.
          let q = sb.from("articles").update({ galley_last_reminder_at: now.toISOString() })
            .eq("id", a.id).eq("status", "galley_proof_sent");
          q = (a as any).galley_last_reminder_at
            ? q.eq("galley_last_reminder_at", (a as any).galley_last_reminder_at)
            : q.is("galley_last_reminder_at", null);
          const { data: won } = await q.select("id");
          if (!won?.length) continue;
          await notify(a.author_id, "Galley Proof Reminder ⏰",
            `Please review the galley proof for "${a.title}" (${a.reference_number}) before ${fmtDate(deadline)}. Without a response it will be treated as approved for publication.`, "warning");
          if (email) {
            await sendEmail(email, `Reminder: Galley Proof Awaiting Your Review (${a.reference_number}) - WWJMRD`,
              emailHtml("Galley Proof Reminder", name, [
                `The galley proof of your article <strong>${escapeEmailHtml(a.title)}</strong> (${escapeEmailHtml(a.reference_number)}) is waiting for your review.`,
                `Please approve it or send your corrections before <strong>${escapeEmailHtml(fmtDate(deadline))}</strong>.`,
                `If we do not receive any correction by the deadline, the galley proof will be considered approved and the article will be published as it is.`,
                `If you need more time, you can extend the deadline once from your article page.`,
              ], { href: `${SITE}/author/articles`, label: "Review Galley Proof" }),
              { articleId: a.id, authorName: name, referenceNumber: a.reference_number, articleTitle: a.title });
          }
        } else {
          const { data: won, error: upErr } = await sb.from("articles").update({
            galley_proof_consent: true,
            galley_proof_status: "approved",
            status: "galley_proof_approved",
            in_publish_queue: true,
            publish_queue_added_at: now.toISOString(),
          }).eq("id", a.id).eq("status", "galley_proof_sent").eq("galley_proof_status", "sent").select("id");
          if (upErr) { console.error("auto-approve failed", a.reference_number, upErr.message); continue; }
          if (!won?.length) continue;
          await notify(a.author_id, "Galley Proof Considered Approved ✅",
            `The galley proof deadline for "${a.title}" (${a.reference_number}) has passed without corrections, so it is considered approved for publication.`, "success");
          const { data: admins } = await sb.from("user_roles").select("user_id").eq("role", "admin");
          if (admins?.length) {
            await sb.from("notifications").insert(admins.map((r: any) => ({
              user_id: r.user_id, title: "Galley Proof Auto-Approved ✅",
              message: `No response from ${name} by the deadline for "${a.title}" (${a.reference_number}). It was approved automatically and added to the publish queue.`,
              type: "success", link: `/admin/articles/${a.id}`,
            })));
          }
          if (email) {
            await sendEmail(email, `Galley Proof Deadline Reached – Considered Approved (${a.reference_number}) - WWJMRD`,
              emailHtml("Galley Proof Considered Approved", name, [
                `The deadline to review the galley proof of your article <strong>${escapeEmailHtml(a.title)}</strong> (${escapeEmailHtml(a.reference_number)}) has been reached.`,
                `You have not provided any correction, which means your article is considered approved for publication. It has moved to final processing and will be published as shown in the galley proof.`,
              ], { href: `${SITE}/author/articles`, label: "Track Your Article" }),
              { articleId: a.id, authorName: name, referenceNumber: a.reference_number, articleTitle: a.title });
          }
        }
      }
    }

    // -------------------------------------------------------------- Inactive
    const cols = "id, title, reference_number, author_id, author_name, author_email, status, submission_date, created_at, inactivity_warning_sent_at, inactivity_warning_status, fee_promise_date, automation_paused, doi_paid, profiles:author_id(full_name,email)";
    if (policy.inactiveEnabled || dryRun) {
      // a) Articles already warned: reject, or clear when the author responded.
      const { data: warned, error: wErr } = await sb.from("articles").select(cols)
        .not("inactivity_warning_sent_at", "is", null).order("inactivity_warning_sent_at").limit(500);
      if (wErr) throw wErr;
      const rejectedRefs: string[] = [];
      for (const a of warned || []) {
        const action = inactivityAction(a as any, now, policy);
        if (action === "none" || action === "warn") continue;
        if (action === "clear") {
          result.inactive.cleared++;
          if (!dryRun) await sb.from("articles").update({ inactivity_warning_sent_at: null, inactivity_warning_status: null }).eq("id", a.id);
          continue;
        }
        result.inactive.rejected++;
        result.inactive.items.push({ reference: a.reference_number, action: "reject", status: a.status });
        if (dryRun || !policy.inactiveEnabled) continue;
        const { data: won, error: upErr } = await sb.from("articles")
          .update({ status: "rejected", in_publish_queue: false })
          .eq("id", a.id).eq("status", a.status as any).not("inactivity_warning_sent_at", "is", null).select("id");
        if (upErr) { console.error("auto-reject failed", a.reference_number, upErr.message); continue; }
        if (!won?.length) continue;
        rejectedRefs.push(a.reference_number);
        const { name, email } = authorOf(a);
        await notify(a.author_id, "Article Rejected – No Response",
          `We did not receive a response for "${a.title}" (${a.reference_number}) within ${policy.graceDays} days of our notice, so it has been rejected automatically.`, "error");
        if (email) {
          await sendEmail(email, `Article Rejected – No Response Received (${a.reference_number}) - WWJMRD`,
            emailHtml("Article Rejected", name, [
              `We wrote to you about your article <strong>${escapeEmailHtml(a.title)}</strong> (${escapeEmailHtml(a.reference_number)}), which was waiting for your action in the stage <strong>${escapeEmailHtml(INACTIVE_STATUS_LABEL[a.status] || a.status)}</strong>.`,
              `As we did not receive any response within ${policy.graceDays} days, the article has been rejected automatically and removed from the active publication process.`,
              `If you still wish to publish it, you are welcome to submit it again as a new article.`,
            ], { href: `${SITE}/author/articles`, label: "Open My Articles" }),
            { articleId: a.id, authorName: name, referenceNumber: a.reference_number, articleTitle: a.title });
        }
      }
      if (rejectedRefs.length) {
        const { data: admins } = await sb.from("user_roles").select("user_id").eq("role", "admin");
        if (admins?.length) {
          await sb.from("notifications").insert(admins.map((r: any) => ({
            user_id: r.user_id, title: "Inactive Articles Rejected",
            message: `${rejectedRefs.length} article(s) were rejected automatically after no response: ${rejectedRefs.slice(0, 15).join(", ")}${rejectedRefs.length > 15 ? "…" : ""}`,
            type: "info", link: "/admin/articles",
          })));
        }
      }

      // b) Articles that are due for their first warning.
      const cutoff = new Date(now);
      cutoff.setMonth(cutoff.getMonth() - policy.months);
      const { data: due, error: dErr } = await sb.from("articles").select(cols)
        .in("status", INACTIVE_STATUSES as unknown as string[]).is("inactivity_warning_sent_at", null)
        .eq("automation_paused", false)
        .or(`submission_date.lte.${cutoff.toISOString()},and(submission_date.is.null,created_at.lte.${cutoff.toISOString()})`)
        .order("created_at").limit(dryRun ? 1000 : 300);
      if (dErr) throw dErr;
      const toWarn = (due || []).filter((a) => inactivityAction(a as any, now, policy) === "warn");
      result.inactive.wouldWarn = toWarn.length;
      if (dryRun) {
        for (const a of toWarn.slice(0, 50)) result.inactive.items.push({ reference: a.reference_number, action: "warn", status: a.status });
      } else if (policy.inactiveEnabled) {
        const respondBy = new Date(now.getTime() + policy.graceDays * 24 * 60 * 60 * 1000);
        for (const a of toWarn.slice(0, MAX_WARNINGS_PER_RUN)) {
          const { data: won } = await sb.from("articles")
            .update({ inactivity_warning_sent_at: now.toISOString(), inactivity_warning_status: a.status })
            .eq("id", a.id).eq("status", a.status as any).is("inactivity_warning_sent_at", null).select("id");
          if (!won?.length) continue;
          result.inactive.warned++;
          const { name, email } = authorOf(a);
          const stage = INACTIVE_STATUS_LABEL[a.status] || a.status;
          await notify(a.author_id, "Action Required Within 2 Days ⚠️",
            `Your article "${a.title}" (${a.reference_number}) is in the stage "${stage}" and we are waiting for your response. Please do the needful by ${fmtDate(respondBy)}, otherwise it will be rejected automatically.`, "warning");
          if (email) {
            await sendEmail(email, `Action Required Within ${policy.graceDays} Days: ${a.reference_number} - WWJMRD`,
              emailHtml("Your Article Is Waiting for Your Response", name, [
                `Your article <strong>${escapeEmailHtml(a.title)}</strong> (${escapeEmailHtml(a.reference_number)}) was submitted more than ${policy.months} months ago and is still in the stage <strong>${escapeEmailHtml(stage)}</strong>.`,
                `We are waiting for your response on this. Kindly do the needful within <strong>${policy.graceDays} days</strong>, by ${escapeEmailHtml(fmtDate(respondBy))}.`,
                `If we do not receive any response from your side, your article will be rejected automatically and removed from our publication process.`,
              ], { href: `${SITE}/author/articles`, label: "Open My Articles" }),
              { articleId: a.id, authorName: name, referenceNumber: a.reference_number, articleTitle: a.title });
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }

    console.log("[deadline-automation]", JSON.stringify({ dryRun, galley: { r: result.galley.reminders, a: result.galley.approved }, inactive: { w: result.inactive.warned, would: result.inactive.wouldWarn, rej: result.inactive.rejected, c: result.inactive.cleared } }));
    return json({ success: true, ...result });
  } catch (e) {
    console.error("article-deadline-automation failed:", (e as Error)?.message || e);
    return json({ error: (e as Error)?.message || "Automation failed" }, 500);
  }
});
