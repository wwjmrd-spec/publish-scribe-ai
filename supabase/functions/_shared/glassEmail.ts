// Semantic email palette. Solid backgrounds remain as fallbacks in Outlook.
export const EMAIL_THEME = { background: '#0d1528', surface: '#151d35', glass: 'rgba(255,255,255,0.08)', border: 'rgba(255,255,255,0.22)', text: '#f4f7fb', muted: '#c4cfdf', accent: '#00d4ff', shadow: '0 16px 40px rgba(0,0,0,0.18)' };
export const escapeEmailHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[c] || c));
export function safeEmailUrl(value: string | undefined, banner = false): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value, banner ? undefined : 'https://wwjmrdai.online'); return url.protocol === 'https:' ? url.href : undefined; } catch { return undefined; }
}
export function bannerHtml(url?: string): string {
  const safe = safeEmailUrl(url, true);
  return safe ? `<img src="${escapeEmailHtml(safe)}" alt="WWJMRD announcement banner" width="560" style="display:block;width:100%;max-width:560px;height:auto;border-radius:8px;margin:0 0 24px;" />` : '';
}
export function wrapGlassEmail(title: string, content: string, banner?: string): string {
  const t = EMAIL_THEME;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeEmailHtml(title)}</title></head><body style="margin:0;background-color:${t.background};color:${t.text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${t.background}"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px"><tr><td align="center" style="padding:0 0 24px"><img src="https://myjbbbytbzzzsaaiohrz.supabase.co/storage/v1/object/public/email-assets/logo.png?v=1" alt="WWJMRD" width="180" style="max-width:180px;height:auto"></td></tr><tr><td>${bannerHtml(banner)}</td></tr><tr><td bgcolor="${t.surface}" style="background-color:${t.surface};background:${t.glass};backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid ${t.border};border-radius:8px;box-shadow:${t.shadow};padding:28px;color:${t.text};line-height:1.7;">${content}</td></tr><tr><td align="center" style="padding:24px;color:${t.muted};font-size:12px">&copy; ${new Date().getFullYear()} WWJMRD. All rights reserved.</td></tr></table></td></tr></table></body></html>`;
}
export function applyGlassTheme(html: string): string {
  // Preserve admin-authored content; update existing branded surfaces only.
  return html.replace(/background-color:\s*#151d35;?/gi, `background-color:${EMAIL_THEME.surface};background:${EMAIL_THEME.glass};backdrop-filter:blur(16px);border:1px solid ${EMAIL_THEME.border};box-shadow:${EMAIL_THEME.shadow};`);
}
export function buildBroadcastEmail(title: string, message: string, link?: string, banner?: string) {
  const safeLink = safeEmailUrl(link);
  const t = EMAIL_THEME;
  const paragraphs = escapeEmailHtml(message).split('\n').filter(s => s.trim()).map(s => `<p style="margin:12px 0;color:${t.muted};">${s}</p>`).join('');
  return wrapGlassEmail(title, `<h1 style="font-size:24px;margin:0 0 24px;color:${t.text};">${escapeEmailHtml(title)}</h1>${paragraphs}${safeLink ? `<p style="margin-top:24px"><a href="${escapeEmailHtml(safeLink)}" style="display:inline-block;padding:12px 24px;background:${t.accent};color:${t.background};border-radius:8px;text-decoration:none;font-weight:600">Open link</a></p>` : ''}<p style="font-size:12px;color:${t.muted};margin-top:28px">WWJMRD author and co-author announcement</p>`, banner);
}
