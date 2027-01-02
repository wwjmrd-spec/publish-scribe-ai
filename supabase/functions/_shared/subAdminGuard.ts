// Server-side limits for sub admins inside admin edge functions, which write
// with the service-role key and therefore bypass the database policies.
// Returns a 403 Response when the caller is a sub admin who is view-only or
// has none of the function's tabs; null for the main admin, authors and any
// caller without a sub_admin_permissions row. Fails closed on lookup errors.

export async function subAdminGuard(
  serviceClient: any,
  userId: string | null | undefined,
  corsHeaders: Record<string, string>,
  tabs?: string[],
): Promise<Response | null> {
  if (!userId) return null;
  const deny = (error: string) =>
    new Response(JSON.stringify({ error }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  try {
    const { data, error } = await serviceClient
      .from("sub_admin_permissions")
      .select("allowed_tabs, can_edit")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) return deny("Your access could not be checked. Please try again.");
    if (!data) return null;
    if (data.can_edit !== true) return deny("Your account is view only and cannot make changes.");
    if (tabs?.length && !tabs.some((t) => (data.allowed_tabs ?? []).includes(t))) {
      return deny("Your account does not have access to this section.");
    }
    return null;
  } catch (_) {
    return deny("Your access could not be checked. Please try again.");
  }
}
