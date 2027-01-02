declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.108.2";
import { corsHeaders } from "npm:@supabase/supabase-js@2.108.2/cors";

import { subAdminGuard } from "../_shared/subAdminGuard.ts";
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

  // Authenticate caller — must be the scheduler (service role) or an admin user.
  // The publicly-known anon key is NOT accepted.
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace("Bearer ", "");
  if (!token) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (token !== serviceKey) {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const adminCheck = createClient(supabaseUrl, serviceKey);
    { const subAdminDenied = await subAdminGuard(adminCheck, user.id, corsHeaders, ["notifications"]); if (subAdminDenied) return subAdminDenied; }
    const { data: roleRow } = await adminCheck
      .from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!roleRow) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  const admin = createClient(supabaseUrl, serviceKey);

  try {
    // Resume durable broadcast sends and refresh confirmed provider events.
    await fetch(`${supabaseUrl}/functions/v1/process-broadcast-queue`, {method:'POST',headers:{Authorization:`Bearer ${serviceKey}`,apikey:serviceKey,'Content-Type':'application/json'},body:'{}'});
    EdgeRuntime.waitUntil(fetch(`${supabaseUrl}/functions/v1/process-broadcast-queue`, {method:'POST',headers:{Authorization:`Bearer ${serviceKey}`,apikey:serviceKey,'Content-Type':'application/json'},body:JSON.stringify({refresh:true})}).then(r=>r.text()).catch(()=>{}));
    const { data: due, error } = await admin
      .from("scheduled_broadcasts")
      .select("*")
      .eq("status", "pending")
      .lte("scheduled_for", new Date().toISOString())
      .order("scheduled_for", { ascending: true })
      .limit(20);

    if (error) throw error;

    const processed: any[] = [];

    for (const job of due || []) {
      // mark processing
      const { data: claimed, error: claimError } = await admin
        .from("scheduled_broadcasts").update({status:"processing"})
        .eq("id",job.id).eq("status","pending").select("id").maybeSingle();
      if (claimError || !claimed) continue;

      try {
        const resp = await fetch(`${supabaseUrl}/functions/v1/send-broadcast`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-internal-secret": serviceKey,
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
          body: JSON.stringify({
            ...job.broadcast_options,
            scheduled_broadcast_id: job.id,
            title: job.title,
            message: job.message,
            type: job.notification_type,
            link: job.link,
            recipients: job.recipients,
            send_email: job.send_email,
            email_provider_override: job.email_provider_override || undefined,
            email_from: job.email_from || undefined,
          }),
        });
        const sendData = await resp.json();
        if (!resp.ok || (sendData as any)?.error) {
          throw new Error((sendData as any)?.error || `send failed (${resp.status})`);
        }

        await admin
          .from("scheduled_broadcasts")
          .update({
            status: sendData.queued && sendData.email_total ? "processing" : "sent",
            processed_at: new Date().toISOString(),
            notifications_sent: (sendData as any)?.notifications_sent ?? null,
            emails_sent: (sendData as any)?.emails_sent ?? null,
            emails_failed: (sendData as any)?.emails_failed ?? null,
          })
          .eq("id", job.id);
        processed.push({ id: job.id, ok: true });
      } catch (e: any) {
        await admin
          .from("scheduled_broadcasts")
          .update({
            status: "failed",
            processed_at: new Date().toISOString(),
            error_message: e?.message || "unknown error",
          })
          .eq("id", job.id);
        processed.push({ id: job.id, ok: false, error: e?.message });
      }
    }

    return new Response(JSON.stringify({ processed_count: processed.length, processed }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("process-scheduled-broadcasts error", err);
    return new Response(JSON.stringify({ error: err?.message || "internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
