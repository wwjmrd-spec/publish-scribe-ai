import { z } from 'zod';

export const AUTHOR_OFFER_KEY = 'author_login_offer';
export function safeOfferLink(value: string): boolean {
  if (/[\s\\\u0000-\u001f]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
}
export const authorOfferSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(100),
  imageUrl: z.string().refine(v => !v || (v.startsWith('https://') && safeOfferLink(v)), 'Use a secure image URL'),
  buttons: z.array(z.object({
    label: z.string().trim().min(1).max(60),
    url: z.string().trim().refine(safeOfferLink, 'Use an app path or an HTTPS link'),
  })),
}).refine(v => !v.enabled || !!v.imageUrl, {message:'Upload an image before enabling the offer',path:['imageUrl']});
export type AuthorOffer = z.infer<typeof authorOfferSchema>;
export const emptyAuthorOffer: AuthorOffer = {enabled:false,title:'Special offer',imageUrl:'',buttons:[]};
export function parseAuthorOffer(raw: string | null | undefined): AuthorOffer | null {
  try { const result=authorOfferSchema.safeParse(JSON.parse(raw || 'null')); return result.success ? result.data : null; }
  catch { return null; }
}
export function offerDismissalKey(userId: string, loginAt: string, revision: string): string {
  return `author-offer:${userId}:${loginAt}:${revision}`;
}
export function shouldShowAuthorOffer(role: string | null, offer: AuthorOffer | null, dismissed: boolean): boolean {
  return role === 'author' && offer?.enabled === true && !!offer.imageUrl && !dismissed;
}