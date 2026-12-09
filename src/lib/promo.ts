import { dayKey } from "@/lib/format";

export const CHECKOUT_PROMO_START = "2026-12-09";
export const CHECKOUT_PROMO_END = "2026-12-15";
export const PUBLIC_CAMPAIGN_START = "2026-12-06";
export const PUBLIC_DISCOUNT_START = "2026-12-08";
export const PUBLIC_DISCOUNT_END = "2026-12-15";
export const NATIONAL_DISCOUNT_RATE = 0.2;

export function isCheckoutPromoToday(now?: Date | null): boolean {
  const today = dayKey(now ?? new Date());
  return today >= CHECKOUT_PROMO_START && today <= CHECKOUT_PROMO_END;
}

export function promoDiscountedPrice(price: number): number {
  return Math.round(price * (1 - NATIONAL_DISCOUNT_RATE));
}

/** True when `public_book_level` already locked in the 20% campaign discount on this appointment. */
export function wasPublicLinkPromo(appt: {
  source?: string | null;
  created_at?: string | null;
  starts_at?: string | null;
}): boolean {
  if (appt.source !== "public" || !appt.created_at || !appt.starts_at) return false;
  const created = dayKey(new Date(appt.created_at));
  const visit = dayKey(new Date(appt.starts_at));
  return created >= PUBLIC_CAMPAIGN_START && visit >= PUBLIC_DISCOUNT_START && visit <= PUBLIC_DISCOUNT_END;
}

/** Effective session price at checkout during 2026-12-09..2026-12-15 (Damascus time). Consultations are never discounted. */
export function checkoutSessionPrice(opts: {
  price: number;
  isConsultation?: boolean | null;
  source?: string | null;
  created_at?: string | null;
  starts_at?: string | null;
  now?: Date | null;
}): { unitPrice: number; discounted: boolean } {
  if (opts.isConsultation || opts.price <= 0 || !isCheckoutPromoToday(opts.now)) {
    return { unitPrice: opts.price, discounted: false };
  }
  if (wasPublicLinkPromo(opts)) {
    return { unitPrice: opts.price, discounted: false };
  }
  return { unitPrice: promoDiscountedPrice(opts.price), discounted: true };
}
