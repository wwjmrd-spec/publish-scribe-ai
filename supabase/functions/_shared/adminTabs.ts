// Admin tabs a sub admin can be given. Shared by the browser and edge
// functions so the menu, the route guard and the server accept the same keys.
// The database policies use the same keys (fees, discounts, email-templates,
// reminders, email-assistant).

export interface AdminTab {
  key: string;
  label: string;
  /** Route prefixes this tab covers; the first one is the tab's own page. */
  paths: string[];
}

export const ADMIN_TABS: AdminTab[] = [
  { key: "dashboard", label: "Dashboard", paths: ["/admin"] },
  { key: "articles", label: "Articles", paths: ["/admin/articles"] },
  { key: "ai-review", label: "AI Review", paths: ["/admin/ai-review"] },
  { key: "settings", label: "Settings", paths: ["/admin/settings", "/admin/ai-settings"] },
  { key: "formatting", label: "Formatting", paths: ["/admin/formatting"] },
  { key: "galley-proofs", label: "Galley Proofs", paths: ["/admin/galley-proofs"] },
  { key: "publish-queue", label: "Publishing Queue", paths: ["/admin/publish-queue"] },
  { key: "authors", label: "Authors", paths: ["/admin/authors"] },
  { key: "submit-for-author", label: "Submit for Author", paths: ["/admin/submit-for-author"] },
  { key: "pro-subscribers", label: "Pro Subscribers", paths: ["/admin/pro-subscribers"] },
  { key: "discounts", label: "Discount Codes", paths: ["/admin/discounts"] },
  { key: "revenue", label: "Revenue", paths: ["/admin/revenue"] },
  { key: "doi-requests", label: "DOI Requests", paths: ["/admin/doi-requests"] },
  { key: "fees", label: "Fee Settings", paths: ["/admin/fees"] },
  { key: "usdt-payments", label: "USDT Payments", paths: ["/admin/usdt-payments"] },
  { key: "reminders", label: "Reminders", paths: ["/admin/reminders"] },
  { key: "notifications", label: "Notifications", paths: ["/admin/notifications"] },
  { key: "email-log", label: "Sent Emails", paths: ["/admin/email-log"] },
  { key: "email-templates", label: "Email Templates", paths: ["/admin/email-templates"] },
  { key: "email-preferences", label: "Email Preferences", paths: ["/admin/email-preferences"] },
  { key: "email-assistant", label: "AI Email Assistant", paths: ["/admin/email-assistant"] },
  { key: "publication-order", label: "Publication Order", paths: ["/admin/publication-order"] },
  { key: "publication-cards", label: "Publication Cards", paths: ["/admin/publication-cards"] },
  { key: "questions", label: "Questions", paths: ["/admin/questions"] },
  { key: "support-tickets", label: "Support Tickets", paths: ["/admin/chatbot/tickets", "/admin/chatbot/history", "/admin/support-tickets"] },
  { key: "chatbot-knowledge", label: "Chatbot Knowledge", paths: ["/admin/chatbot/knowledge"] },
  { key: "chatbot-faq", label: "Chatbot FAQs", paths: ["/admin/chatbot/faq"] },
  { key: "chatbot-analytics", label: "Chatbot Analytics", paths: ["/admin/chatbot/analytics"] },
  { key: "chatbot-integrations", label: "Chatbot Integrations", paths: ["/admin/chatbot/integrations"] },
  { key: "payment-activity", label: "Payment Activity", paths: ["/admin/payment-activity"] },
  { key: "bug-reports", label: "Bug Reports", paths: ["/admin/bug-reports"] },
];

export const ADMIN_TAB_KEYS = ADMIN_TABS.map((t) => t.key);

/** Pages every admin account may open; the Sub Admins page is main-admin only. */
export const ALWAYS_ALLOWED_ADMIN_PATH = "/admin/profile";
export const SUB_ADMINS_PATH = "/admin/sub-admins";

export interface AdminAccess {
  isSubAdmin: boolean;
  allowedTabs: string[];
  canEdit: boolean;
}

const clean = (path: string) => path.replace(/[?#].*$/, "").replace(/\/+$/, "") || "/";

/** The tab an admin address belongs to (longest matching prefix), or null. */
export function adminTabForPath(pathname: string): AdminTab | null {
  const path = clean(pathname);
  let best: AdminTab | null = null;
  let bestLength = -1;
  for (const tab of ADMIN_TABS) {
    for (const prefix of tab.paths) {
      // "/admin" is the dashboard only, never a prefix of the other pages.
      const hit = prefix === "/admin" ? path === "/admin" : path === prefix || path.startsWith(prefix + "/");
      if (hit && prefix.length > bestLength) {
        best = tab;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

/** Whether this admin account may open the address. Unknown admin pages are closed to sub admins. */
export function canAccessAdminPath(access: AdminAccess | null | undefined, pathname: string): boolean {
  if (!access?.isSubAdmin) return true;
  const path = clean(pathname);
  if (path === ALWAYS_ALLOWED_ADMIN_PATH) return true;
  const tab = adminTabForPath(path);
  return !!tab && access.allowedTabs.includes(tab.key);
}

/** Where a sub admin lands when the page they asked for is closed to them. */
export function firstAllowedAdminPath(access: AdminAccess | null | undefined): string {
  if (!access?.isSubAdmin) return "/admin";
  const tab = ADMIN_TABS.find((t) => access.allowedTabs.includes(t.key));
  return tab ? tab.paths[0] : ALWAYS_ALLOWED_ADMIN_PATH;
}
