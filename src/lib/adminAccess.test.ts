import { describe, expect, it } from 'vitest';
import { canAccessAdminPath, firstAllowedAdminPath, adminTabForPath, type AdminAccess } from './adminAccess';

const sub = (allowedTabs: string[], canEdit = false): AdminAccess => ({ isSubAdmin: true, allowedTabs, canEdit });

describe('sub admin tab access', () => {
  it('lets the main admin open every admin page', () => {
    expect(canAccessAdminPath(null, '/admin/revenue')).toBe(true);
    expect(canAccessAdminPath({ isSubAdmin: false, allowedTabs: [], canEdit: true }, '/admin/sub-admins')).toBe(true);
  });

  it('opens only the tabs the sub admin was given, including their detail pages', () => {
    const access = sub(['articles', 'payment-activity']);
    expect(canAccessAdminPath(access, '/admin/articles')).toBe(true);
    expect(canAccessAdminPath(access, '/admin/articles/abc-123')).toBe(true);
    expect(canAccessAdminPath(access, '/admin/payment-activity')).toBe(true);
    expect(canAccessAdminPath(access, '/admin/revenue')).toBe(false);
    expect(canAccessAdminPath(access, '/admin/fees')).toBe(false);
    expect(canAccessAdminPath(access, '/admin/authors/xyz')).toBe(false);
  });

  it('does not treat the dashboard as access to every page', () => {
    const access = sub(['dashboard']);
    expect(canAccessAdminPath(access, '/admin')).toBe(true);
    expect(canAccessAdminPath(access, '/admin/')).toBe(true);
    expect(canAccessAdminPath(access, '/admin/articles')).toBe(false);
  });

  it('never opens the Sub Admins page or unknown admin pages to a sub admin, but always the profile', () => {
    const access = sub(['dashboard', 'settings']);
    expect(canAccessAdminPath(access, '/admin/sub-admins')).toBe(false);
    expect(canAccessAdminPath(access, '/admin/something-new')).toBe(false);
    expect(canAccessAdminPath(sub([]), '/admin/profile')).toBe(true);
  });

  it('sends a sub admin to their first allowed tab', () => {
    expect(firstAllowedAdminPath(sub(['formatting', 'articles']))).toBe('/admin/articles');
    expect(firstAllowedAdminPath(sub([]))).toBe('/admin/profile');
    expect(firstAllowedAdminPath(null)).toBe('/admin');
  });

  it('maps chat history to Support Tickets and AI settings to Settings', () => {
    expect(adminTabForPath('/admin/chatbot/history')?.key).toBe('support-tickets');
    expect(adminTabForPath('/admin/ai-settings')?.key).toBe('settings');
    expect(adminTabForPath('/admin/email-assistant/drafts')?.key).toBe('email-assistant');
  });
});
