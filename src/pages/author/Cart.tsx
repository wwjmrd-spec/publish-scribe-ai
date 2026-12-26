import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { GlassCard } from '@/components/layout/GlassCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { GlassSpinner } from '@/components/ui/GlassSpinner';
import { useToast } from '@/hooks/use-toast';
import { useRazorpay } from '@/hooks/useRazorpay';
import { usePayment, PaymentGateway, BinanceOrderResult } from '@/hooks/usePayment';
import { useSubscription } from '@/hooks/useSubscription';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PriceTag, getOldPrice } from '@/components/ui/PriceTag';
import { supabase } from '@/integrations/supabase/client';
import { queryTimeout } from '@/lib/queryTimeout';
import { useSearchParams } from 'react-router-dom';
import {
  isFreeBenefit, nextPlanBenefit, planBenefitState, planPageCount, subscriptionPeriodStart,
  type PlanBenefitKind,
} from '../../../supabase/functions/_shared/planBenefits';
import {
  ShoppingCart,
  FileText,
  Tag,
  AlertCircle,
  CreditCard,
  Trash2,
  Loader2,
  Crown,
  Users,
  Globe,
  Copy,
  Check,
  Clock,
} from 'lucide-react';

/** Categories a discount code can be limited to. */
type DiscountPart = 'article_fee' | 'pro_plan' | 'review_report' | 'doi' | 'other';
const ALL_DISCOUNT_PARTS: DiscountPart[] = ['article_fee', 'pro_plan', 'review_report', 'doi', 'other'];

/** Decode a stored applies_to value into the cart categories it covers. */
function parseAppliesTo(value?: string | null): DiscountPart[] {
  const v = (value || 'all').trim();
  if (v === 'all') return [...ALL_DISCOUNT_PARTS];
  if (v === 'both') return ['article_fee', 'pro_plan'];
  const parts = v
    .split(',')
    .map((p) => p.trim())
    .filter((p): p is DiscountPart => (ALL_DISCOUNT_PARTS as string[]).includes(p));
  return parts.length ? parts : [...ALL_DISCOUNT_PARTS];
}

const PART_LABELS: Record<DiscountPart, string> = {
  article_fee: 'article fees',
  pro_plan: 'Pro plan',
  review_report: 'review reports',
  doi: 'DOI fees',
  other: 'other items',
};

/** Is an article at the given 0-based position covered by the code's position limit? */
function positionAllowed(index: number, limit?: string | null): boolean {
  switch ((limit || 'any').trim()) {
    case 'first': return index === 0;
    case 'second': return index === 1;
    case 'first_two': return index < 2;
    default: return true;
  }
}

const POSITION_TEXT: Record<string, string> = {
  first: 'your 1st article',
  second: 'your 2nd article',
  first_two: 'your 1st & 2nd articles',
};


export default function Cart() {
  const { user, isIndian } = useAuth();
  const { items: cartItems, removeItem, clearCart } = useCart();
  const { subscription } = useSubscription();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [searchParams, setSearchParams] = useSearchParams();
  const { isLoaded: razorpayLoaded } = useRazorpay();
  const {
    isProcessing,
    binanceOrder,
    processRazorpayPayment,
    processPayPalPayment,
    capturePayPalPayment,
    processBinancePayment,
    submitBinanceTxHash,
    clearBinanceOrder,
  } = usePayment();
  const [paymentMethod, setPaymentMethod] = useState<PaymentGateway>('razorpay');
  const [preferredCurrency, setPreferredCurrency] = useState<'INR' | 'USD' | 'USDT'>(isIndian ? 'INR' : 'USD');

  const [selectedArticles, setSelectedArticles] = useState<string[]>([]);
  const [doiArticles, setDoiArticles] = useState<string[]>([]);
  const [discountCode, setDiscountCode] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState<{
    id?: string | null;
    code: string;
    value: number;
    type: 'percentage' | 'fixed';
    appliesTo?: string | null;
    positionLimit?: string | null;
    specificArticleIds?: string[] | null;
  } | null>(null);

  const [applyingDiscount, setApplyingDiscount] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [copied, setCopied] = useState(false);
  const [policyAccepted, setPolicyAccepted] = useState(false);

  const currency = preferredCurrency;
  const currencySymbol = preferredCurrency === 'INR' ? '₹' : preferredCurrency === 'USDT' ? '₮' : '$';
  const useIndianFees = preferredCurrency === 'INR';

  const {
    data: pendingArticles,
    isLoading: articlesLoading,
    isError: articlesError,
    error: articlesErrorDetails,
    refetch: refetchArticles,
  } = useQuery({
    queryKey: ['pending-articles', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('articles')
        .select('id, title, reference_number, created_at, status, publication_type, page_count, author_declared_page_count, detected_page_count, server_page_count, doi_paid')
        .eq('author_id', user?.id)
        // Authors may pay the publication fee at any pre-payment stage.
        .in('status', ['submitted', 'under_review', 'ai_review_generated', 'revision_requested', 'revised_submitted', 'revised_review_generated', 'manuscript_accepted', 'pending_fee'])
        .order('created_at', { ascending: false })
        .limit(100)
        .abortSignal(queryTimeout());
      if (error) throw error;
      return data;
    },
    enabled: !!user?.id,
  });

  const { data: fees } = useQuery({
    queryKey: ['publication-fees'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('publication_fees_public')
        .select('*')
        .limit(1)
        .abortSignal(queryTimeout())
        .single();
      if (error) throw error;
      return data;
    },
  });

  // Pro plan article benefits already used (free short articles this month, longer articles counted).
  const { data: planCtx } = useQuery({
    queryKey: ['plan-benefit-context', user?.id],
    queryFn: async () => {
      const { data: sub, error: subError } = await supabase
        .from('user_subscriptions')
        .select('starts_at, expires_at')
        .eq('user_id', user!.id).eq('is_active', true).eq('plan_type', 'pro')
        .order('starts_at', { ascending: false }).limit(1).maybeSingle();
      if (subError) throw subError;
      if (!sub || (sub.expires_at && new Date(sub.expires_at) <= new Date())) return { startsAt: null, rows: [] };
      const { data: rows, error } = await supabase
        .from('plan_article_benefits' as any)
        .select('kind, created_at')
        .eq('user_id', user!.id);
      if (error) throw error;
      return { startsAt: sub.starts_at as string, rows: (rows || []) as unknown as { kind: string; created_at: string }[] };
    },
    enabled: !!user?.id && subscription.plan === 'pro',
  });

  // Track cart visit
  useEffect(() => {
    if (!user?.id) return;
    supabase.from('payment_activity').insert({
      user_id: user.id,
      user_email: user.email || '',
      user_name: user.user_metadata?.full_name || user.email || '',
      event_type: 'cart_visit',
    }).then(() => {});
  }, [user?.id]);

  // Available discount codes admin chose to publicly list
  const { data: availableCodes } = useQuery({
    queryKey: ['cart-available-discount-codes'],
    queryFn: async () => {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('discount_codes')
        .select('id, code, discount_type, discount_value, currency, end_date, applies_to')
        .eq('show_in_cart', true)
        .eq('is_active', true)
        .gt('end_date', nowIso)
        .order('created_at', { ascending: false })
        .limit(20)
        .abortSignal(queryTimeout());
      if (error) return [];
      return data || [];
    },
    enabled: !!user?.id,
  });


  // Auto-apply latest unused referral/welcome discount code, OR admin-configured default code
  useEffect(() => {
    if (!user?.id || appliedDiscount) return;
    (async () => {
      // 1) Prefer personal referral/welcome code
      const { data } = await supabase
        .from('discount_codes')
        .select('id, code, discount_type, discount_value, currency, is_active, used_count, end_date, applies_to, article_position_limit, specific_article_ids, max_uses_per_user')
        .eq('created_by', user.id)
        .or('code.like.REF-%,code.like.WELCOME-%')
        .eq('is_active', true)
        .gt('end_date', new Date().toISOString())
        .order('created_at', { ascending: false });
      const fresh = (data ?? []).find((d: any) => (d.used_count ?? 0) === 0);
      if (fresh) {
        const perUser = Number((fresh as any).max_uses_per_user ?? 0);
        const used = perUser > 0 ? await countSuccessfulRedemptions((fresh as any).id) : 0;
        if (perUser > 0 && used >= perUser) return;
        setDiscountCode(fresh.code);
        setAppliedDiscount({
          id: (fresh as any).id ?? null,
          code: fresh.code,
          value: Number(fresh.discount_value),
          type: fresh.discount_type as 'percentage' | 'fixed',
          appliesTo: fresh.applies_to ?? null,
          positionLimit: (fresh as any).article_position_limit ?? null,
          specificArticleIds: (fresh as any).specific_article_ids ?? null,
        });
        toast({
          title: 'Referral discount applied 🎁',
          description: fresh.discount_type === 'percentage'
            ? `${fresh.discount_value}% off — code ${fresh.code}`
            : `${fresh.discount_value} off — code ${fresh.code}`,
        });
        return;
      }
      // 2) Prefer the admin-marked Default coupon (is_default + auto_apply)
      const { data: defaultCoupon } = await supabase.rpc('get_default_auto_apply_discount' as any);
      const def: any = Array.isArray(defaultCoupon) ? defaultCoupon[0] : defaultCoupon;
      if (def && def.is_active) {
        const minCart = Number(def.min_cart_value ?? 0);
        if (minCart > 0 && subtotal < minCart) return;
        const perUser = Number(def.max_uses_per_user ?? 0);
        if (perUser > 0 && (await countSuccessfulRedemptions(def.id)) >= perUser) return;
        setDiscountCode(def.code);
        setAppliedDiscount({
          id: def.id ?? null,
          code: def.code,
          value: Number(def.discount_value),
          type: def.discount_type as 'percentage' | 'fixed',
          appliesTo: def.applies_to ?? null,
          positionLimit: def.article_position_limit ?? null,
          specificArticleIds: def.specific_article_ids ?? null,
        });
        toast({
          title: 'Default discount applied 🎁',
          description: `${def.discount_type === 'percentage' ? def.discount_value + '%' : def.discount_value} off — code ${def.code}`,
        });
        return;
      }


      // 3) Legacy fallback: admin_settings auto_apply_discount_code
      const { data: cfg } = await supabase
        .from('admin_settings').select('setting_value').eq('setting_key', 'auto_apply_discount_code').maybeSingle();
      const adminCode = (cfg?.setting_value as string | undefined)?.trim();
      if (!adminCode) return;
      const { data: lookup } = await supabase.rpc('lookup_discount_code' as any, { p_code: adminCode });
      const promo: any = Array.isArray(lookup) ? lookup[0] : lookup;
      if (!promo || !promo.is_active) return;
      const promoPerUser = Number(promo.max_uses_per_user ?? 0);
      if (promoPerUser > 0 && (await countSuccessfulRedemptions(promo.id)) >= promoPerUser) return;
      setDiscountCode(promo.code);
      setAppliedDiscount({
        id: promo.id ?? null,
        code: promo.code,
        value: Number(promo.discount_value),
        type: promo.discount_type as 'percentage' | 'fixed',
        appliesTo: promo.applies_to ?? null,
        positionLimit: promo.article_position_limit ?? null,
        specificArticleIds: promo.specific_article_ids ?? null,
      });

      toast({
        title: 'Discount applied 🎁',
        description: `${promo.discount_type === 'percentage' ? promo.discount_value + '%' : promo.discount_value} off — code ${promo.code}`,
      });
    })();
  }, [user?.id]);


  // Handle PayPal return
  useEffect(() => {
    const paypalStatus = searchParams.get('paypal');
    if (paypalStatus === 'success') {
      setSearchParams({}, { replace: true });
      capturePayPalPayment(() => {
        queryClient.invalidateQueries({ queryKey: ['pending-articles'] });
        queryClient.invalidateQueries({ queryKey: ['user-subscription'] });
        queryClient.invalidateQueries({ queryKey: ['published-articles'] });
        queryClient.invalidateQueries({ queryKey: ['plan-usage'] });
        setSelectedArticles([]);
        setDoiArticles([]);
        setAppliedDiscount(null);
        setDiscountCode('');
        clearCart();
      });
    } else if (paypalStatus === 'cancelled') {
      setSearchParams({}, { replace: true });
      toast({
        title: 'Payment cancelled',
        description: 'You cancelled the PayPal payment. You can try again when ready.',
      });
    }
  }, []);

  const feePerArticle = useMemo(() => {
    if (!fees) return useIndianFees ? 2500 : 79;
    if (preferredCurrency === 'USDT') return Number(fees.usdt_fee ?? fees.international_fee);
    return useIndianFees ? Number(fees.indian_fee) : Number(fees.international_fee);
  }, [fees, useIndianFees, preferredCurrency]);

  const doiFee = useMemo(() => {
    const f: any = fees;
    if (!f) return useIndianFees ? 500 : 10;
    if (preferredCurrency === 'USDT') return Number(f.usdt_doi_fee ?? f.international_doi_fee ?? 10);
    return useIndianFees ? Number(f.indian_doi_fee ?? 500) : Number(f.international_doi_fee ?? 10);
  }, [fees, useIndianFees, preferredCurrency]);

  // Filter out invalid cart items
  const validCartItems = useMemo(() => {
    return cartItems.filter(item => {
      if (item.type === 'pro_subscription' && subscription.plan === 'pro') return false;
      return true;
    });
  }, [cartItems, subscription.plan]);

  /**
   * Pro plan benefit for each article: selected articles in the order they are
   * sent to checkout (the server prices them in the same order), then what each
   * unselected article would get if it were added next.
   */
  const planBenefits = useMemo(() => {
    const out: Record<string, PlanBenefitKind | null> = {};
    const startsAt = (planCtx as any)?.startsAt as string | null | undefined;
    if (subscription.plan !== 'pro' || !startsAt) return out;
    const state = planBenefitState((planCtx as any).rows || [], subscriptionPeriodStart(startsAt));
    const byId = new Map((pendingArticles || []).map((a) => [a.id, a]));
    for (const id of selectedArticles) {
      const a = byId.get(id);
      if (a) out[id] = nextPlanBenefit(planPageCount(a as any), state);
    }
    for (const a of pendingArticles || []) {
      if (!(a.id in out)) out[a.id] = nextPlanBenefit(planPageCount(a as any), { ...state });
    }
    return out;
  }, [planCtx, subscription.plan, pendingArticles, selectedArticles]);

  const isPlanFree = React.useCallback((id: string) => isFreeBenefit(planBenefits[id] ?? null), [planBenefits]);
  const chargedArticleIds = useMemo(() => selectedArticles.filter((id) => !isPlanFree(id)), [selectedArticles, isPlanFree]);

  const articleSubtotal = useMemo(() => {
    return chargedArticleIds.length * feePerArticle;
  }, [chargedArticleIds.length, feePerArticle]);

  // DOI selection is independent of publication-fee selection.
  const doiSubtotal = useMemo(() => {
    return doiArticles.length * doiFee;
  }, [doiArticles, doiFee]);

  const cartItemsSubtotal = useMemo(() => {
    if (preferredCurrency === 'USDT' && fees) {
      return validCartItems.reduce((sum, item) => {
        if (item.type === 'pro_subscription') return sum + Number(fees.usdt_pro_fee ?? fees.international_pro_fee);
        if (item.type === 'coauthor_certificate') return sum + Number(fees.usdt_coauthor_fee ?? fees.international_coauthor_fee);
        if (item.type === 'doi' || item.type === 'legacy_doi') return sum + doiFee;
        return sum + item.amount;
      }, 0);
    }
    if (useIndianFees) return validCartItems.reduce((sum, item) => sum + item.amount, 0);
    return validCartItems.reduce(
      (sum, item) => sum + ((item.type === 'doi' || item.type === 'legacy_doi') ? doiFee : item.amount),
      0,
    );
  }, [validCartItems, preferredCurrency, fees, doiFee, useIndianFees]);

  const subtotal = articleSubtotal + doiSubtotal + cartItemsSubtotal;

  /** Per-category amount of the current cart, used to scope discounts. */
  const categoryTotals = useMemo(() => {
    const priceOf = (item: typeof validCartItems[number]) => {
      if (preferredCurrency === 'USDT' && fees) {
        if (item.type === 'pro_subscription') return Number((fees as any).usdt_pro_fee ?? (fees as any).international_pro_fee);
        if (item.type === 'coauthor_certificate') return Number((fees as any).usdt_coauthor_fee ?? (fees as any).international_coauthor_fee);
        if (item.type === 'doi' || item.type === 'legacy_doi') return doiFee;
        return item.amount;
      }
      if (useIndianFees) return item.amount;
      return (item.type === 'doi' || item.type === 'legacy_doi') ? doiFee : item.amount;
    };

    const totals: Record<string, number> = {
      article_fee: articleSubtotal,
      doi: doiSubtotal,
      pro_plan: 0,
      review_report: 0,
      other: 0,
    };
    validCartItems.forEach((item) => {
      const price = priceOf(item);
      if (item.type === 'pro_subscription') totals.pro_plan += price;
      else if (item.type === 'review_report') totals.review_report += price;
      else if (item.type === 'doi' || item.type === 'legacy_doi') totals.doi += price;
      else if (item.type === 'article_edit') totals.other += price;
      else totals.other += price;
    });
    return totals;
  }, [validCartItems, articleSubtotal, doiSubtotal, preferredCurrency, fees, doiFee, useIndianFees]);

  /** Selected articles that a position/specific-article limited code may cover. */
  const eligibleArticleIdsFor = React.useCallback(
    (positionLimit?: string | null, specificIds?: string[] | null) => {
      const ordered = [...(pendingArticles || [])].sort(
        (a, b) => new Date(a.created_at as string).getTime() - new Date(b.created_at as string).getTime(),
      );
      return ordered
        .filter((a, idx) => (selectedArticles.includes(a.id) || doiArticles.includes(a.id)) && positionAllowed(idx, positionLimit))
        .filter((a) => !specificIds?.length || specificIds.includes(a.id))
        .map((a) => a.id);
    },
    [pendingArticles, selectedArticles, doiArticles],
  );

  /** Discountable amount for a code, honouring Applies To + article position limits. */
  const baseFor = React.useCallback(
    (appliesTo?: string | null, positionLimit?: string | null, specificIds?: string[] | null) => {
      const parts = parseAppliesTo(appliesTo);
      const eligibleIds = eligibleArticleIdsFor(positionLimit, specificIds);
      return parts.reduce((sum, p) => {
        if (p === 'article_fee') return sum + eligibleIds.filter((id) => chargedArticleIds.includes(id)).length * feePerArticle;
        if (p === 'doi') {
          const doiCount = eligibleIds.filter((id) => doiArticles.includes(id)).length;
          const cartDoi = validCartItems.filter((i) => i.type === 'doi' || i.type === 'legacy_doi').length;
          // Cart DOI add-ons are not article-position based, so include them only when unrestricted.
          const restricted = (positionLimit || 'any') !== 'any' || !!specificIds?.length;
          return sum + doiCount * doiFee + (restricted ? 0 : cartDoi * doiFee);
        }
        return sum + (categoryTotals[p] ?? 0);
      }, 0);
    },
    [eligibleArticleIdsFor, chargedArticleIds, feePerArticle, doiArticles, doiFee, validCartItems, categoryTotals],
  );

  const discountBase = useMemo(() => {
    if (!appliedDiscount) return 0;
    return baseFor(appliedDiscount.appliesTo, appliedDiscount.positionLimit, appliedDiscount.specificArticleIds);
  }, [appliedDiscount, baseFor]);


  const discountAmountValue = useMemo(() => {
    if (!appliedDiscount) return 0;
    if (appliedDiscount.type === 'percentage') {
      return (discountBase * appliedDiscount.value) / 100;
    }
    return Math.min(appliedDiscount.value, discountBase);
  }, [appliedDiscount, discountBase]);

  const total = subtotal - discountAmountValue;
  const totalItemCount = selectedArticles.length + doiArticles.length + validCartItems.length;

  // A short article is free with Pro only together with its DOI fee.
  const planDoiMissing = useMemo(() => selectedArticles.filter((id) => {
    if (planBenefits[id] !== 'short_free') return false;
    const a = (pendingArticles || []).find((x) => x.id === id) as any;
    return !a?.doi_paid && !doiArticles.includes(id) && !validCartItems.some((i) => i.type === 'doi' && i.articleId === id);
  }), [selectedArticles, planBenefits, pendingArticles, doiArticles, validCartItems]);

  // Nothing to pay: only plan-free articles are selected.
  const isPlanClaim = selectedArticles.length > 0 && chargedArticleIds.length === 0
    && doiArticles.length === 0 && validCartItems.length === 0 && planDoiMissing.length === 0;
  const [claiming, setClaiming] = useState(false);

  // Old-price savings for each selected article (publication fee + its DOI add-on).
  const oldPriceSavings = useMemo(() => {
    const feeKey = preferredCurrency === 'USDT' ? 'usdt_fee' : useIndianFees ? 'indian_fee' : 'international_fee';
    const doiKey = preferredCurrency === 'USDT' ? 'usdt_doi_fee' : useIndianFees ? 'indian_doi_fee' : 'international_doi_fee';
    const feeOld = getOldPrice(fees as any, feeKey, feePerArticle) ?? feePerArticle;
    const doiOld = getOldPrice(fees as any, doiKey, doiFee) ?? doiFee;
    const feeSaving = Math.max(0, feeOld - feePerArticle);
    const doiSaving = Math.max(0, doiOld - doiFee);
    return (pendingArticles || [])
      .filter((a) => selectedArticles.includes(a.id) || doiArticles.includes(a.id))
      .map((a) => ({
        id: a.id,
        title: a.title,
        saving: (selectedArticles.includes(a.id) ? feeSaving : 0) + (doiArticles.includes(a.id) ? doiSaving : 0),
      }));
  }, [pendingArticles, selectedArticles, doiArticles, fees, preferredCurrency, useIndianFees, feePerArticle, doiFee]);

  const totalSaving = oldPriceSavings.reduce((sum, a) => sum + a.saving, 0);

  const toggleArticle = (articleId: string) => {
    const adding = !selectedArticles.includes(articleId);
    setSelectedArticles((prev) =>
      prev.includes(articleId)
        ? prev.filter((id) => id !== articleId)
        : [...prev, articleId]
    );
    // Free short article with Pro: the DOI fee is the only charge, so tick it.
    const a = (pendingArticles || []).find((x) => x.id === articleId) as any;
    if (adding && planBenefits[articleId] === 'short_free' && a && !a.doi_paid) {
      setDoiArticles((prev) => (prev.includes(articleId) ? prev : [...prev, articleId]));
    }
  };

  const selectAll = () => {
    if (pendingArticles) {
      if (selectedArticles.length === pendingArticles.length) {
        setSelectedArticles([]);
        setDoiArticles([]);
      } else {
        setSelectedArticles(pendingArticles.map((a) => a.id));
      }
    }
  };

  /** How many times this author already used a code in a SUCCESSFUL payment. */
  const countSuccessfulRedemptions = React.useCallback(async (codeId?: string | null) => {
    if (!codeId || !user?.id) return 0;
    const { data: reds } = await supabase
      .from('discount_redemptions')
      .select('id, payment_id')
      .eq('discount_code_id', codeId)
      .eq('user_id', user.id);
    if (!reds?.length) return 0;
    const paymentIds = reds.map((r) => r.payment_id).filter(Boolean) as string[];
    if (!paymentIds.length) return 0;
    const { data: pays } = await supabase
      .from('payments')
      .select('id, payment_status')
      .in('id', paymentIds);
    return (pays || []).filter((p) => p.payment_status === 'success').length;
  }, [user?.id]);

  const applyDiscountCode = async (codeOverride?: string) => {
    const trimmedCode = (codeOverride ?? discountCode).trim().toUpperCase();

    const DISCOUNT_CODE_REGEX = /^[A-Z0-9_-]{4,20}$/;
    if (!trimmedCode || !DISCOUNT_CODE_REGEX.test(trimmedCode)) {
      toast({ title: 'Invalid format', description: 'Discount code must be 4-20 characters (letters, numbers, hyphens, underscores)', variant: 'destructive' });
      return;
    }


    setApplyingDiscount(true);
    try {
      const { data: rows, error } = await supabase
        .rpc('lookup_discount_code' as any, { p_code: trimmedCode });
      const data: any = Array.isArray(rows) ? rows[0] : rows;

      if (error || !data) {
        toast({ title: 'Invalid discount code', description: 'The code you entered is invalid or expired', variant: 'destructive' });
        setAppliedDiscount(null);
        return;
      }

      const now = new Date();
      if (now < new Date(data.start_date) || now > new Date(data.end_date)) {
        toast({ title: 'Discount code expired', description: 'This code is no longer valid', variant: 'destructive' });
        setAppliedDiscount(null);
        return;
      }

      const effectiveCurrency = preferredCurrency === 'USDT' ? 'USD' : preferredCurrency;
      if (data.currency !== 'BOTH' && data.currency !== effectiveCurrency && data.currency !== 'USDT') {
        toast({ title: 'Invalid currency', description: `This code is only valid for ${data.currency} payments`, variant: 'destructive' });
        setAppliedDiscount(null);
        return;
      }

      if (data.usage_limit && data.used_count >= data.usage_limit) {
        toast({ title: 'Discount limit reached', description: 'This code has reached its usage limit', variant: 'destructive' });
        setAppliedDiscount(null);
        return;
      }

      // Per-author limit — counts only codes already used in a successful payment.
      const maxPerUser = Number(data.max_uses_per_user ?? 0);
      if (maxPerUser > 0) {
        const used = await countSuccessfulRedemptions(data.id);
        if (used >= maxPerUser) {
          toast({
            title: 'Already used',
            description: maxPerUser === 1
              ? 'This code can be used only once per author and you have already used it.'
              : `This code can be used ${maxPerUser} times per author and you have used it ${used} times.`,
            variant: 'destructive',
          });
          setAppliedDiscount(null);
          return;
        }
      }

      const minCart = Number(data.min_cart_value ?? 0);
      if (minCart > 0 && subtotal < minCart) {
        toast({
          title: 'Minimum cart value not met',
          description: `This code requires a cart subtotal of at least ${currencySymbol}${minCart}`,
          variant: 'destructive',
        });
        setAppliedDiscount(null);
        return;
      }

      // Only discount the categories + article positions this code applies to.
      const parts = parseAppliesTo(data.applies_to);
      const eligible = baseFor(data.applies_to, data.article_position_limit, data.specific_article_ids);
      if (eligible <= 0) {
        const posText = POSITION_TEXT[(data.article_position_limit || 'any') as string];
        toast({
          title: 'Not applicable',
          description: posText
            ? `This code applies only to ${posText} (${parts.map((p) => PART_LABELS[p]).join(', ')}).`
            : `This code only applies to ${parts.map((p) => PART_LABELS[p]).join(', ')}.`,
          variant: 'destructive',
        });
        setAppliedDiscount(null);
        return;
      }

      setAppliedDiscount({
        id: data.id ?? null,
        code: data.code,
        value: Number(data.discount_value),
        type: data.discount_type as 'percentage' | 'fixed',
        appliesTo: data.applies_to ?? null,
        positionLimit: data.article_position_limit ?? null,
        specificArticleIds: data.specific_article_ids ?? null,
      });

      const amount = data.discount_type === 'percentage'
        ? (eligible * Number(data.discount_value)) / 100
        : Math.min(Number(data.discount_value), eligible);
      const posText = POSITION_TEXT[(data.article_position_limit || 'any') as string];
      toast({
        title: 'Discount applied!',
        description: `${currencySymbol}${amount.toLocaleString()} off — applies to ${parts.map((p) => PART_LABELS[p]).join(', ')}${posText ? ` (${posText})` : ''}`,
      });

    } catch (error) {
      console.error('Discount error:', error);
      toast({ title: 'Error applying discount', variant: 'destructive' });
    } finally {
      setApplyingDiscount(false);
    }
  };

  const removeDiscount = () => {
    setAppliedDiscount(null);
    setDiscountCode('');
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: 'Copied!', description: 'Address copied to clipboard' });
  };

  const handlePayment = async () => {
    if (totalItemCount === 0) {
      toast({ title: 'No items selected', description: 'Please select at least one item to pay for', variant: 'destructive' });
      return;
    }

    if (planDoiMissing.length > 0) {
      toast({ title: 'DOI fee required', description: 'With the Pro plan a short article is published free and only the DOI fee is paid. Please tick "Add DOI" for it.', variant: 'destructive' });
      return;
    }

    if (isPlanClaim) {
      setClaiming(true);
      try {
        const { data, error } = await supabase.functions.invoke('claim-plan-article', {
          body: { articleIds: selectedArticles, currency },
        });
        if (error) throw error;
        if (data?.error) throw new Error(typeof data.error === 'string' ? data.error : 'Could not publish with your plan');
        toast({ title: 'Published free with your Pro plan', description: 'No payment was needed. Your article has moved to the next stage.' });
        queryClient.invalidateQueries({ queryKey: ['pending-articles'] });
        queryClient.invalidateQueries({ queryKey: ['plan-benefit-context'] });
        setSelectedArticles([]);
      } catch (error) {
        toast({ title: 'Could not publish with your plan', description: error instanceof Error ? error.message : 'Please try again', variant: 'destructive' });
      } finally {
        setClaiming(false);
      }
      return;
    }

    if (paymentMethod === 'razorpay' && !razorpayLoaded) {
      toast({ title: 'Loading payment gateway', description: 'Please wait a moment and try again.' });
      return;
    }

    const items = [
      ...selectedArticles.map(id => ({ type: 'article_fee' as const, articleId: id })),
      ...doiArticles
        .filter(id => !validCartItems.some((item) => item.type === 'doi' && item.articleId === id))
        .map(id => ({ type: 'doi' as const, articleId: id })),
      ...validCartItems.map(item => ({
        type: item.type as 'pro_subscription' | 'coauthor_certificate' | 'review_report' | 'article_edit' | 'doi' | 'legacy_doi',
        articleId: item.articleId,
        coAuthorId: item.coAuthorId,
        requestId: item.requestId,
      })),
    ];

    // Track pay_clicked for each selected article
    if (user?.id) {
      const trackingRows: any[] = [];
      for (const artId of selectedArticles) {
        const art = pendingArticles?.find(a => a.id === artId);
        trackingRows.push({
          user_id: user.id,
          user_email: user.email || '',
          user_name: user.user_metadata?.full_name || user.email || '',
          event_type: 'pay_clicked',
          product_type: 'article_fee',
          article_id: artId,
          article_title: art?.title || '',
          article_reference: art?.reference_number || '',
          payment_gateway: paymentMethod,
          currency,
          amount: isPlanFree(artId) ? 0 : feePerArticle,
        });
      }
      for (const item of validCartItems) {
        trackingRows.push({
          user_id: user.id,
          user_email: user.email || '',
          user_name: user.user_metadata?.full_name || user.email || '',
          event_type: 'pay_clicked',
          product_type: item.type,
          payment_gateway: paymentMethod,
          currency,
          amount: item.amount,
        });
      }
      if (trackingRows.length > 0) {
        supabase.from('payment_activity').insert(trackingRows).then(() => {});
      }
    }

    const paymentData = {
      items,
      amount: subtotal,
      currency: currency as 'INR' | 'USD' | 'USDT',
      discountCode: appliedDiscount?.code,
      discountAmount: discountAmountValue,
    };

    const onSuccess = () => {
      queryClient.invalidateQueries({ queryKey: ['pending-articles'] });
      queryClient.invalidateQueries({ queryKey: ['user-subscription'] });
      queryClient.invalidateQueries({ queryKey: ['published-articles'] });
      queryClient.invalidateQueries({ queryKey: ['plan-usage'] });
      queryClient.invalidateQueries({ queryKey: ['plan-benefit-context'] });
      setSelectedArticles([]);
      setDoiArticles([]);
      setAppliedDiscount(null);
      setDiscountCode('');
      clearCart();
    };

    try {
      if (paymentMethod === 'razorpay') {
        await processRazorpayPayment(
          paymentData,
          user?.email || '',
          user?.user_metadata?.full_name || user?.email || '',
          onSuccess
        );
      } else if (paymentMethod === 'paypal') {
        await processPayPalPayment(paymentData, () => {});
      } else if (paymentMethod === 'binance') {
        await processBinancePayment(paymentData);
      }
    } catch (error) {
      console.error('Payment error:', error);
      // The server may have just measured the article's pages; refresh what the cart shows.
      queryClient.invalidateQueries({ queryKey: ['pending-articles'] });
      toast({
        title: 'Payment failed',
        description: error instanceof Error ? error.message : 'An error occurred',
        variant: 'destructive',
      });
    }
  };

  const handleSubmitTxHash = async () => {
    if (!binanceOrder || !txHash.trim()) {
      toast({ title: 'Transaction hash required', description: 'Please enter the USDT transaction hash', variant: 'destructive' });
      return;
    }
    try {
      await submitBinanceTxHash(binanceOrder.paymentId, txHash.trim());
      setTxHash('');
      queryClient.invalidateQueries({ queryKey: ['pending-articles'] });
      setSelectedArticles([]);
      setDoiArticles([]);
      setAppliedDiscount(null);
      setDiscountCode('');
      clearCart();
    } catch {
      // error handled in hook
    }
  };

  const hasArticles = (pendingArticles?.length ?? 0) > 0;
  const hasCartItems = validCartItems.length > 0;
  const isEmpty = !hasArticles && !hasCartItems;

  if (articlesLoading) {
    return (
      <DashboardLayout type="author">
        <div className="flex items-center justify-center h-64">
          <GlassSpinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  if (articlesError) {
    return (
      <DashboardLayout type="author">
        <GlassCard className="max-w-xl mx-auto text-center py-10">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto mb-4" />
          <h2 className="font-display text-xl font-semibold mb-2">Cart could not load</h2>
          <p className="text-muted-foreground mb-6">
            The server took too long to return your pending-fee articles. Please retry; the page will no longer stay stuck on the loading ring.
          </p>
          {articlesErrorDetails instanceof Error && (
            <p className="text-xs text-muted-foreground mb-4 break-words">{articlesErrorDetails.message}</p>
          )}
          <Button onClick={() => refetchArticles()}>Retry</Button>
        </GlassCard>
      </DashboardLayout>
    );
  }

  // Binance USDT payment modal/view
  if (binanceOrder) {
    return (
      <DashboardLayout type="author">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <div className="max-w-lg mx-auto">
            <GlassCard>
              <div className="text-center mb-6">
                <div className="w-16 h-16 rounded-full bg-amber-500/20 flex items-center justify-center mx-auto mb-4">
                  <span className="text-3xl">₮</span>
                </div>
                <h2 className="font-display text-2xl font-bold mb-1">Send USDT Payment</h2>
                <p className="text-muted-foreground text-sm">
                  Send exactly the amount below to the wallet address via <span className="font-semibold text-amber-500">{binanceOrder.network}</span> network
                </p>
              </div>

              {/* Amount */}
              <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 text-center mb-4">
                <p className="text-sm text-muted-foreground mb-1">Amount to Send</p>
                <p className="text-3xl font-bold text-amber-500">
                  {binanceOrder.amount} USDT
                </p>
                <p className="text-xs text-muted-foreground mt-1">Network: {binanceOrder.network} (TRC-20)</p>
              </div>

              {/* Wallet Address */}
              <div className="space-y-2 mb-6">
                <label className="text-sm font-medium">Wallet Address</label>
                <div className="flex items-center gap-2 p-3 rounded-lg bg-[hsl(var(--glass-bg))] border border-[hsl(var(--glass-border))]">
                  <code className="flex-1 text-xs sm:text-sm break-all font-mono">
                    {binanceOrder.walletAddress}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 h-8 w-8"
                    onClick={() => copyToClipboard(binanceOrder.walletAddress)}
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  </Button>
                </div>
              </div>

              {/* Transaction Hash Input */}
              <div className="space-y-2 mb-6">
                <label className="text-sm font-medium">Transaction Hash</label>
                <p className="text-xs text-muted-foreground">After sending USDT, paste your transaction hash here</p>
                <Input
                  value={txHash}
                  onChange={(e) => setTxHash(e.target.value)}
                  placeholder="e.g. 0x1234abcd..."
                  className="glass-input font-mono text-sm"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => clearBinanceOrder()}
                  disabled={isProcessing}
                >
                  Cancel
                </Button>
                <Button
                  className="flex-1 bg-amber-500 hover:bg-amber-600 text-black"
                  onClick={handleSubmitTxHash}
                  disabled={isProcessing || !txHash.trim()}
                >
                  {isProcessing ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting...</>
                  ) : (
                    'Submit Transaction'
                  )}
                </Button>
              </div>

              <div className="mt-4 p-3 rounded-lg bg-[hsl(var(--glass-bg))] border border-[hsl(var(--glass-border))]">
                <div className="flex items-start gap-2">
                  <Clock className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  <p className="text-xs text-muted-foreground">
                    Once submitted, our admin will verify your transaction. This usually takes a few hours.
                    You'll receive a notification when verified.
                  </p>
                </div>
              </div>
            </GlassCard>
          </div>
        </motion.div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout type="author">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        {/* Header */}
        <div className="mb-8">
          <h1 className="font-display text-3xl font-bold mb-2">Payment Cart</h1>
          <p className="text-muted-foreground">
            Review and pay for all your items in one go
          </p>
          {/* Currency Preference */}
          <div className="mt-4 flex items-center gap-3">
            <Globe className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">Preferred Currency:</span>
            <div className="flex rounded-lg border border-[hsl(var(--glass-border))] overflow-hidden">
              <button
                type="button"
                className={`px-4 py-1.5 text-sm font-medium transition-all duration-200 ${
                  preferredCurrency === 'INR'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-[hsl(var(--glass-bg))] text-muted-foreground hover:bg-[hsl(var(--glass-bg-strong))]'
                }`}
                onClick={() => {
                  setPreferredCurrency('INR');
                  setPaymentMethod('razorpay');
                  setAppliedDiscount(null);
                  setDiscountCode('');
                }}
              >
                ₹ INR
              </button>
              <button
                type="button"
                className={`px-4 py-1.5 text-sm font-medium transition-all duration-200 ${
                  preferredCurrency === 'USD'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-[hsl(var(--glass-bg))] text-muted-foreground hover:bg-[hsl(var(--glass-bg-strong))]'
                }`}
                onClick={() => {
                  setPreferredCurrency('USD');
                  setPaymentMethod('razorpay');
                  setAppliedDiscount(null);
                  setDiscountCode('');
                }}
              >
                $ USD
              </button>
              <button
                type="button"
                className={`px-4 py-1.5 text-sm font-medium transition-all duration-200 ${
                  preferredCurrency === 'USDT'
                    ? 'bg-amber-500 text-black'
                    : 'bg-[hsl(var(--glass-bg))] text-muted-foreground hover:bg-[hsl(var(--glass-bg-strong))]'
                }`}
                onClick={() => {
                  setPreferredCurrency('USDT');
                  setPaymentMethod('binance');
                  setAppliedDiscount(null);
                  setDiscountCode('');
                }}
              >
                ₮ USDT
              </button>
            </div>
          </div>
        </div>

        {isEmpty ? (
          <GlassCard className="text-center py-16">
            <div className="w-20 h-20 rounded-full bg-[hsl(var(--glass-bg-strong))] flex items-center justify-center mx-auto mb-6">
              <ShoppingCart className="w-10 h-10 text-muted-foreground" />
            </div>
            <h3 className="font-display text-xl font-semibold mb-2">Cart is empty</h3>
            <p className="text-muted-foreground">No items are pending payment at the moment</p>
          </GlassCard>
        ) : (
          <div className="flex flex-col lg:grid lg:grid-cols-3 gap-6">
            {/* Items List */}
            <div className="lg:col-span-2 space-y-4">
              {/* Pending Articles */}
              {hasArticles && (
                <GlassCard>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-5 h-5 text-primary shrink-0" />
                      <h2 className="font-display text-lg sm:text-xl font-semibold truncate">
                        Articles ({pendingArticles?.length})
                      </h2>
                    </div>
                    <Button variant="ghost" size="sm" onClick={selectAll} className="shrink-0 self-start sm:self-auto">
                      {selectedArticles.length === pendingArticles?.length ? 'Deselect All' : 'Select All'}
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {pendingArticles?.map((article) => (
                      <div
                        key={article.id}
                        className={`flex items-start gap-3 p-3 sm:p-4 rounded-lg transition-all duration-300 cursor-pointer ${
                          selectedArticles.includes(article.id)
                            ? 'bg-primary/10 border border-primary/30'
                            : 'bg-[hsl(var(--glass-bg))] hover:bg-[hsl(var(--glass-bg-strong))] border border-transparent'
                        }`}
                        onClick={() => toggleArticle(article.id)}
                      >
                        <Checkbox
                          checked={selectedArticles.includes(article.id)}
                          onClick={(event) => event.stopPropagation()}
                          onCheckedChange={() => toggleArticle(article.id)}
                          aria-label={`Publication fee for ${article.reference_number}`}
                          className="data-[state=checked]:bg-primary data-[state=checked]:border-primary mt-1 shrink-0"
                        />
                        <div className="hidden sm:flex w-10 h-10 rounded-lg bg-[hsl(var(--glass-bg-strong))] items-center justify-center shrink-0">
                          <FileText className="w-5 h-5 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm sm:text-base line-clamp-2 sm:truncate">{article.title}</p>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <p className="text-xs sm:text-sm text-muted-foreground">{article.reference_number}</p>
                            {isPlanFree(article.id) ? (
                              <span className="shrink-0 text-right">
                                <span className="text-xs text-muted-foreground line-through mr-2">{currencySymbol}{feePerArticle.toLocaleString()}</span>
                                <span className="font-semibold text-sm sm:text-base text-emerald-400">Free with Pro</span>
                              </span>
                            ) : (
                              <PriceTag settings={fees as any} feeKey={(preferredCurrency === 'USDT' ? 'usdt_fee' : useIndianFees ? 'indian_fee' : 'international_fee')} price={feePerArticle} symbol={currencySymbol} className="font-semibold text-sm sm:text-base shrink-0" />
                            )}
                          </div>
                          {planBenefits[article.id] === 'short_free' && !(article as any).doi_paid && (
                            <p className="mt-1 text-xs text-emerald-400">Pro plan: publication is free for this short article — only the DOI fee is paid.</p>
                          )}
                          {planBenefits[article.id] === 'long_free' && (
                            <p className="mt-1 text-xs text-emerald-400">Pro plan: this is your 4th longer article, so it is free.</p>
                          )}
                          {!(article as any).doi_paid && (
                            <label
                              className="mt-2 flex items-center gap-2 text-xs sm:text-sm cursor-pointer"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Checkbox
                                checked={doiArticles.includes(article.id)}
                                aria-label={`DOI fee for ${article.reference_number}`}
                                onCheckedChange={(c) =>
                                  setDoiArticles((prev) =>
                                    c ? [...prev, article.id] : prev.filter((id) => id !== article.id),
                                  )
                                }
                                className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                              />
                              <span className="text-muted-foreground">
                                Add DOI for this article
                                <span className="ml-1 font-semibold text-foreground">
                                  +{currencySymbol}{doiFee.toLocaleString()}
                                </span>
                              </span>
                            </label>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}

              {/* Cart Items */}
              {hasCartItems && (
                <GlassCard>
                  <div className="flex items-center gap-2 mb-4">
                    <ShoppingCart className="w-5 h-5 text-primary" />
                    <h2 className="font-display text-xl font-semibold">Other Items ({validCartItems.length})</h2>
                  </div>
                  <div className="space-y-3">
                    {validCartItems.map((item) => (
                      <div key={item.id} className="flex items-start gap-3 p-3 sm:p-4 rounded-lg bg-[hsl(var(--glass-bg))] border border-transparent">
                        <div className="hidden sm:flex w-10 h-10 rounded-lg bg-[hsl(var(--glass-bg-strong))] items-center justify-center shrink-0">
                          {item.type === 'pro_subscription' ? <Crown className="w-5 h-5 text-primary" /> : item.type === 'review_report' ? <FileText className="w-5 h-5 text-primary" /> : <Users className="w-5 h-5 text-primary" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm sm:text-base line-clamp-2 sm:truncate">{item.label}</p>
                          <p className="text-xs sm:text-sm text-muted-foreground line-clamp-1">{item.description}</p>
                          <div className="flex items-center justify-between gap-2 mt-1 sm:hidden">
                            <p className="font-semibold text-sm">{currencySymbol}{item.amount.toLocaleString()}</p>
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => removeItem(item.id)}>
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                        <div className="hidden sm:flex items-center gap-3">
                          <p className="font-semibold">{currencySymbol}{item.amount.toLocaleString()}</p>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" onClick={() => removeItem(item.id)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}
            </div>

            {/* Order Summary */}
            <div className="space-y-4">
              <GlassCard>
                <h2 className="font-display text-xl font-semibold mb-4">Order Summary</h2>
                <div className="space-y-4">
                  {/* Discount Code */}
                  <div className="space-y-2">
                    <label className="text-sm text-muted-foreground">Discount Code</label>
                    {appliedDiscount ? (
                      <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                        <Tag className="w-4 h-4 text-emerald-500" />
                        <span className="flex-1 font-mono font-medium">{appliedDiscount.code}</span>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={removeDiscount}>
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <Input
                          value={discountCode}
                          onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
                          placeholder="Enter code"
                          className="glass-input uppercase"
                        />
                        <Button variant="outline" onClick={() => applyDiscountCode()} disabled={applyingDiscount || !discountCode.trim()}>
                          {applyingDiscount ? <GlassSpinner size="sm" /> : 'Apply'}
                        </Button>
                      </div>
                    )}
                    {!appliedDiscount && (availableCodes?.length ?? 0) > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs text-muted-foreground">Available codes — tap to apply</p>
                        <div className="flex flex-wrap gap-1.5">
                          {availableCodes?.map((c: any) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setDiscountCode(c.code);
                                applyDiscountCode(c.code);
                              }}

                              className="group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-primary/10 hover:bg-primary/20 border border-primary/30 transition-colors"
                              title={`Valid until ${new Date(c.end_date).toLocaleDateString()}`}
                            >
                              <Tag className="w-3 h-3" />
                              <span className="font-mono font-semibold">{c.code}</span>
                              <span className="text-muted-foreground">
                                {c.discount_type === 'percentage' ? `${c.discount_value}% off` : `${c.discount_value} off`}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Summary */}
                  <div className="pt-4 border-t border-[hsl(var(--glass-border))] space-y-3">
                    {selectedArticles.length > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Articles ({selectedArticles.length})</span>
                        <span>{currencySymbol}{articleSubtotal.toLocaleString()}</span>
                      </div>
                    )}
                    {doiSubtotal > 0 && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">
                          DOI ({doiArticles.length})
                        </span>
                        <span>{currencySymbol}{doiSubtotal.toLocaleString()}</span>
                      </div>
                    )}
                    {validCartItems.map((item) => (
                      <div key={item.id} className="flex justify-between text-sm">
                        <span className="text-muted-foreground truncate mr-2">
                          {item.type === 'pro_subscription' ? 'Pro Plan' : item.label}
                        </span>
                        <span className="flex-shrink-0">{currencySymbol}{item.amount.toLocaleString()}</span>
                      </div>
                    ))}
                    {appliedDiscount && (
                      <div className="flex justify-between text-sm text-emerald-500">
                        <span>
                          Discount
                          {discountBase < subtotal && (
                            <span className="block text-xs text-muted-foreground">
                              on {parseAppliesTo(appliedDiscount.appliesTo).map((p) => PART_LABELS[p]).join(', ')} ({currencySymbol}{discountBase.toLocaleString()})
                            </span>
                          )}
                        </span>
                        <span>-{currencySymbol}{discountAmountValue.toLocaleString()}</span>
                      </div>
                    )}
                    {totalSaving > 0 && (
                      <div className="flex justify-between text-sm text-emerald-500">
                        <span>
                          You are saving
                          {selectedArticles.length > 1 && (
                            <span className="block text-xs text-muted-foreground mt-0.5 space-y-0.5">
                              {oldPriceSavings.filter((a) => a.saving > 0).map((a) => (
                                <span key={a.id} className="block truncate max-w-[240px]">
                                  “{a.title}” — {currencySymbol}{a.saving.toLocaleString()}
                                </span>
                              ))}
                            </span>
                          )}
                        </span>
                        <span className="flex-shrink-0">{currencySymbol}{totalSaving.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-lg font-bold pt-3 border-t border-[hsl(var(--glass-border))]">
                      <span>Total</span>
                      <span className="gradient-text">{currencySymbol}{total.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Payment Method Selection */}
                  <div className="space-y-2">
                    <label className="text-sm text-muted-foreground">Payment Method</label>
                    {preferredCurrency === 'USDT' ? (
                      <div className="grid grid-cols-1 gap-2">
                        <button
                          type="button"
                          className="flex items-center justify-center gap-2 p-3 rounded-lg border border-amber-500 bg-amber-500/10 text-foreground text-sm font-medium"
                        >
                          <span className="text-lg">₮</span>
                          Binance (USDT)
                        </button>
                      </div>
                    ) : (
                      <div className={`grid ${preferredCurrency === 'INR' ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                        <button
                          type="button"
                          className={`flex items-center justify-center gap-2 p-3 rounded-lg border text-sm font-medium transition-all duration-200 ${
                            paymentMethod === 'razorpay'
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-[hsl(var(--glass-border))] bg-[hsl(var(--glass-bg))] text-muted-foreground hover:bg-[hsl(var(--glass-bg-strong))]'
                          }`}
                          onClick={() => setPaymentMethod('razorpay')}
                        >
                          <CreditCard className="w-4 h-4" />
                          Razorpay
                        </button>
                        {preferredCurrency === 'USD' && (
                          <button
                            type="button"
                            className={`flex items-center justify-center gap-2 p-3 rounded-lg border text-sm font-medium transition-all duration-200 ${
                              paymentMethod === 'paypal'
                                ? 'border-primary bg-primary/10 text-foreground'
                                : 'border-[hsl(var(--glass-border))] bg-[hsl(var(--glass-bg))] text-muted-foreground hover:bg-[hsl(var(--glass-bg-strong))]'
                            }`}
                            onClick={() => setPaymentMethod('paypal')}
                          >
                            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M7.076 21.337H2.47a.641.641 0 0 1-.633-.74L4.944.901C5.026.382 5.474 0 5.998 0h7.46c2.57 0 4.578.543 5.69 1.81 1.01 1.15 1.304 2.42 1.012 4.287-.023.143-.047.288-.077.437-.983 5.05-4.349 6.797-8.647 6.797h-2.19c-.524 0-.968.382-1.05.9l-1.12 7.106zm14.146-14.42a3.35 3.35 0 0 0-.607-.541c-.013.076-.026.175-.041.254-.93 4.778-4.005 7.201-9.138 7.201h-2.19a.563.563 0 0 0-.556.479l-1.187 7.527h-.506l-.24 1.516a.56.56 0 0 0 .554.647h3.882c.46 0 .85-.334.922-.788.06-.26.76-4.852.816-5.09a.932.932 0 0 1 .923-.788h.58c3.76 0 6.705-1.528 7.565-5.946.36-1.847.174-3.388-.777-4.471z"/>
                            </svg>
                            PayPal
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Refund & Cancellation Policy */}
                  <div className="flex items-start gap-3 p-3 rounded-lg bg-[hsl(var(--glass-bg))] border border-[hsl(var(--glass-border))]">
                    <Checkbox
                      id="policy-accept"
                      checked={policyAccepted}
                      onCheckedChange={(checked) => setPolicyAccepted(checked === true)}
                      className="mt-0.5"
                    />
                    <label htmlFor="policy-accept" className="text-xs text-muted-foreground cursor-pointer leading-relaxed">
                      I have read and accept the Refund & Cancellation Policy.{' '}
                      <a href="https://wwjmrd.com/refund-and-cancellation" target="_blank" rel="noopener noreferrer" className="text-primary underline hover:text-primary/80">
                        Click here to read
                      </a>
                    </label>
                  </div>

                  {planDoiMissing.length > 0 && (
                    <p className="text-xs text-amber-400">
                      Tick "Add DOI" for the article that is free with your Pro plan — the DOI fee is the only charge for it.
                    </p>
                  )}

                  {/* Payment Button */}
                  <Button
                    className={`w-full ${preferredCurrency === 'USDT' ? 'bg-amber-500 hover:bg-amber-600 text-black' : 'gradient-primary hover:shadow-[0_0_30px_hsl(var(--primary)/0.5)]'}`}
                    size="lg"
                    disabled={totalItemCount === 0 || isProcessing || claiming || !policyAccepted || planDoiMissing.length > 0}
                    onClick={handlePayment}
                  >
                    {isPlanClaim ? (
                      claiming
                        ? <><Loader2 className="w-5 h-5 mr-2 animate-spin" />Publishing...</>
                        : <><Crown className="w-5 h-5 mr-2" />Publish free with Pro plan</>
                    ) : isProcessing ? (
                      <><Loader2 className="w-5 h-5 mr-2 animate-spin" />Processing...</>
                    ) : preferredCurrency === 'USDT' ? (
                      <><span className="text-lg mr-2">₮</span>Pay with USDT</>
                    ) : (
                      <><CreditCard className="w-5 h-5 mr-2" />{paymentMethod === 'razorpay' ? 'Pay with Razorpay' : 'Pay with PayPal'}</>
                    )}
                  </Button>

                  <p className="text-xs text-center text-muted-foreground">
                    {preferredCurrency === 'USDT'
                      ? 'Send USDT via TRC-20 network. Admin verification required.'
                      : `Secure payment via ${paymentMethod === 'razorpay' ? 'Razorpay' : 'PayPal'}`}
                  </p>
                </div>
              </GlassCard>

              {/* Payment Info */}
              <GlassCard className="text-sm">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-medium">Payment Information</p>
                    <p className="text-muted-foreground">
                      Publication fee per article: <PriceTag settings={fees as any} feeKey={(preferredCurrency === 'USDT' ? 'usdt_fee' : useIndianFees ? 'indian_fee' : 'international_fee')} price={feePerArticle} symbol={currencySymbol} className="inline-flex align-middle" />
                    </p>
                    {preferredCurrency === 'USDT' && (
                      <p className="text-muted-foreground">
                        USDT payments are verified manually by admin within a few hours.
                      </p>
                    )}
                    <p className="text-muted-foreground">
                      All items will be processed in a single payment.
                    </p>
                  </div>
                </div>
              </GlassCard>
            </div>
          </div>
        )}
      </motion.div>
    </DashboardLayout>
  );
}
