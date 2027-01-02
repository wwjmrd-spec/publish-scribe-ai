// Main-admin tool: list, create, update and remove sub admins.
// A sub admin holds the admin role plus a sub_admin_permissions row that lists
// the tabs they may open and whether they can make changes.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";
import { ADMIN_TAB_KEYS } from "../_shared/adminTabs.ts";

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Tabs = z.array(z.string()).max(100).transform((tabs) => [...new Set(tabs)])
  .refine((tabs) => tabs.every((t) => ADMIN_TAB_KEYS.includes(t)), "Unknown tab");

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("save"),
    email: z.string().trim().toLowerCase().email().max(255),
    full_name: z.string().trim().max(100).optional(),
    allowed_tabs: Tabs,
    can_edit: z.boolean(),
  }),
  z.object({ action: z.literal("remove"), user_id: z.string().uuid() }),
]);

function tempPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%&*"];
  const all = sets.join("");
  const rand = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const chars = sets.map((s) => s[rand(s.length)]);
  for (let i = 0; i < 10; i++) chars.push(all[rand(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Unauthorized" }, 401);

    const sb = createClient(url, serviceKey);
    const { data: userData, error: userErr } = await sb.auth.getUser(token);
    const callerId = userData?.user?.id;
    if (userErr || !callerId) return json({ error: "Unauthorized" }, 401);

    // Only the main admin (admin role and not a sub admin) may manage sub admins.
    const { data: isFull, error: fullErr } = await sb.rpc("is_full_admin", { _user_id: callerId });
    if (fullErr || isFull !== true) return json({ error: "Only the main admin can manage sub admins." }, 403);

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
    const b = parsed.data;

    if (b.action === "list") {
      const { data: rows, error } = await sb.from("sub_admin_permissions")
        .select("user_id, allowed_tabs, can_edit, created_at, updated_at").order("created_at");
      if (error) return json({ error: error.message }, 500);
      const ids = (rows ?? []).map((r) => r.user_id);
      const { data: profiles } = ids.length
        ? await sb.from("profiles").select("id, full_name, email").in("id", ids)
        : { data: [] as any[] };
      const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));
      return json({
        sub_admins: (rows ?? []).map((r) => ({
          ...r,
          full_name: byId.get(r.user_id)?.full_name ?? "",
          email: byId.get(r.user_id)?.email ?? "",
        })),
      });
    }

    if (b.action === "remove") {
      const { data: existing } = await sb.from("sub_admin_permissions").select("user_id").eq("user_id", b.user_id).maybeSingle();
      if (!existing) return json({ error: "This account is not a sub admin." }, 404);
      // Take the admin role away first: if the second step fails, the account
      // is an author with a leftover permissions row, never a full admin.
      const { error: roleErr } = await sb.from("user_roles").update({ role: "author" }).eq("user_id", b.user_id);
      if (roleErr) return json({ error: roleErr.message }, 500);
      const { error: delErr } = await sb.from("sub_admin_permissions").delete().eq("user_id", b.user_id);
      if (delErr) return json({ error: delErr.message }, 500);
      return json({ ok: true });
    }

    // save: create or update
    const { data: profile } = await sb.from("profiles").select("id, full_name, email").ilike("email", b.email.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    let targetId: string | null = profile?.id ?? null;
    let newPassword: string | null = null;

    if (targetId) {
      if (targetId === callerId) return json({ error: "You cannot make your own account a sub admin." }, 400);
      const { data: targetIsFull } = await sb.rpc("is_full_admin", { _user_id: targetId });
      if (targetIsFull === true) return json({ error: "This account is a main admin and cannot be changed here." }, 400);
    } else {
      if (!b.full_name) return json({ error: "No account uses this email. Enter a name to create one." }, 400);
      newPassword = tempPassword();
      const { data: created, error: createErr } = await sb.auth.admin.createUser({
        email: b.email,
        password: newPassword,
        email_confirm: true,
        user_metadata: { full_name: b.full_name, must_reset_password: true, created_by_admin: callerId },
      });
      if (createErr || !created?.user) return json({ error: createErr?.message || "Could not create the account." }, 400);
      targetId = created.user.id;
      await sb.from("profiles").upsert({ id: targetId, email: b.email, full_name: b.full_name });
    }

    // Permissions row first: an admin role without this row would be a full admin.
    const { error: permErr } = await sb.from("sub_admin_permissions").upsert({
      user_id: targetId,
      allowed_tabs: b.allowed_tabs,
      can_edit: b.can_edit,
      created_by: callerId,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (permErr) return json({ error: permErr.message }, 500);

    const { data: saved } = await sb.from("sub_admin_permissions").select("user_id").eq("user_id", targetId).maybeSingle();
    if (!saved) return json({ error: "Permissions were not saved; the account was not given access." }, 500);

    const { error: roleErr } = await sb.from("user_roles").upsert({ user_id: targetId, role: "admin" }, { onConflict: "user_id" });
    if (roleErr) return json({ error: roleErr.message }, 500);

    return json({ ok: true, user_id: targetId, created: !!newPassword, temp_password: newPassword });
  } catch (e) {
    console.error("manage-sub-admin failed", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
