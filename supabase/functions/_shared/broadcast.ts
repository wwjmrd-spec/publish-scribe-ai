export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export function uniqueEmailTargets<T extends { email: string }>(targets: T[]): T[] {
  const map = new Map<string, T>();
  for (const target of targets) {
    const email = normalizeEmail(target.email);
    if (validEmail(email) && !map.has(email)) map.set(email, { ...target, email });
  }
  return [...map.values()];
}
export function providerDeliveryStatus(event: string): string | null {
  if (event === 'bounced' || event === 'email.bounced') return 'bounced';
  if (event === 'complained' || event === 'email.complained') return 'complained';
  if (['delivered', 'opened', 'clicked', 'email.delivered', 'email.opened', 'email.clicked'].includes(event)) return 'delivered';
  if (event === 'failed' || event === 'email.failed') return 'failed';
  return null;
}
export async function collectPages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await fetchPage(from, from + 499);
    if (error) throw error;
    all.push(...(data || []));
    if ((data?.length || 0) < 500) return all;
  }
}
