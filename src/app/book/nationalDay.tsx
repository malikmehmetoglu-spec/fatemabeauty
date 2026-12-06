"use client";

/**
 * Temporary Syrian National Day campaign on book.fatema.beauty:
 *   - Active automatically in Damascus time from Tuesday 2026-12-08 through 2026-12-15 inclusive
 *     (reverts automatically on 2026-12-16 00:00 Damascus time).
 *   - Consultations paused for the first 3 days: 2026-12-08 through 2026-12-10 inclusive (back on 2026-12-11).
 *   - 20% discount on session services when the appointment date falls in 2026-12-08..2026-12-15.
 *   - Preview before Dec 8 with `?national=1` in the URL.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { dayKey, money } from "@/lib/format";
import s from "./nationalDay.module.css";

export const NATIONAL_START = "2026-12-08";
export const NATIONAL_END = "2026-12-15";
export const CONSULT_PAUSE_START = "2026-12-08";
export const CONSULT_PAUSE_END = "2026-12-10";
export const NATIONAL_DISCOUNT = 0.2;

export function discountedSyp(price: number): number {
  return Math.round(price * (1 - NATIONAL_DISCOUNT));
}

export function isDiscountDay(day: string | null | undefined): boolean {
  return !!day && day >= NATIONAL_START && day <= NATIONAL_END;
}

export function useNationalPromo(now: Date | null) {
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setPreview(q.get("national") === "1" || q.get("preview") === "national");
  }, []);

  const today = dayKey(now ?? new Date());
  const promoActive = preview || (today >= NATIONAL_START && today <= NATIONAL_END);
  const consultPaused = preview || (today >= CONSULT_PAUSE_START && today <= CONSULT_PAUSE_END);

  return { promoActive, consultPaused, preview };
}

function RedStarSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 1.8l2.95 6.26 6.85.85-5.05 4.73 1.32 6.78L12 17.05l-6.07 3.37 1.32-6.78L2.2 8.91l6.85-.85L12 1.8z" />
    </svg>
  );
}

/** Signature animated 3 Red Stars symbol of the Syrian National Flag. */
export function ThreeRedStars({ size = 16 }: { size?: number }) {
  return (
    <span className={s.trio} aria-hidden="true">
      <span className={s.star}><RedStarSvg size={size} /></span>
      <span className={s.star}><RedStarSvg size={Math.round(size * 1.12)} /></span>
      <span className={s.star}><RedStarSvg size={size} /></span>
    </span>
  );
}

const FLOATING_STARS: { top: string; left?: string; right?: string; size: number; dur: string; delay: string; op: number }[] = [
  { top: "14%", right: "6%", size: 15, dur: "8.5s", delay: "0s", op: 0.34 },
  { top: "24%", left: "7%", size: 18, dur: "10s", delay: "1.4s", op: 0.3 },
  { top: "48%", right: "4%", size: 13, dur: "9.2s", delay: "2.8s", op: 0.25 },
  { top: "62%", left: "5%", size: 16, dur: "11s", delay: "0.8s", op: 0.28 },
  { top: "78%", right: "10%", size: 14, dur: "9.8s", delay: "3.6s", op: 0.24 },
  { top: "36%", left: "14%", size: 12, dur: "8.8s", delay: "4.2s", op: 0.22 },
];

/** Ambient floating red stars & subtle trios decorating the page background. */
export function NationalStarsAmbient() {
  return (
    <div className={s.ambient} aria-hidden="true">
      <div className={s.floatTrio} style={{ top: 22, left: "8%" }}>
        <RedStarSvg size={11} />
        <RedStarSvg size={13} />
        <RedStarSvg size={11} />
      </div>
      <div className={s.floatTrio} style={{ top: 96, right: "9%", animationDelay: "1.8s" }}>
        <RedStarSvg size={10} />
        <RedStarSvg size={12} />
        <RedStarSvg size={10} />
      </div>
      {FLOATING_STARS.map((st, idx) => (
        <span
          key={idx}
          className={s.floatStar}
          style={{
            top: st.top,
            left: st.left,
            right: st.right,
            ["--dur" as string]: st.dur,
            ["--delay" as string]: st.delay,
            ["--max-op" as string]: st.op,
          } as CSSProperties}
        >
          <RedStarSvg size={st.size} />
        </span>
      ))}
    </div>
  );
}

/** Celebratory Syrian National Day banner (`compact` for phone CardFlow header, default for desktop hero). */
export function NationalDayBanner({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className={s.compactBanner} role="region" aria-label="عرض اليوم الوطني السوري">
        <div className={s.ribbon} aria-hidden="true" />
        <ThreeRedStars size={13} />
        <div className={s.compactText}>
          اليوم الوطني السوري
          <span className={s.compactSub}>خصم 20% على جلسات 8 – 15 ديسمبر</span>
        </div>
        <span className={`${s.compactBadge} latin`} dir="ltr">-20%</span>
      </div>
    );
  }

  return (
    <div className={s.banner} role="region" aria-label="عرض اليوم الوطني السوري">
      <div className={s.ribbon} aria-hidden="true" />
      <div className={s.bannerMain}>
        <div className={s.emblemBox}>
          <ThreeRedStars size={16} />
        </div>
        <div>
          <div className={s.bannerTitle}>
            <span>احتفالاً باليوم الوطني السوري</span>
          </div>
          <div className={s.bannerSub}>
            خصم استثنائي <b style={{ color: "#CE1126" }}>20%</b> على جميع جلسات العناية بالبشرة للمواعيد المحجوزة بين <b>8 و15 ديسمبر</b>
          </div>
        </div>
      </div>
      <span className={s.discountPill}>
        <span>خصم</span>
        <span className="latin" dir="ltr">20%</span>
      </span>
    </div>
  );
}

/** Strikethrough original price + discounted price (-20%). */
export function PromoPrice({
  price,
  priceFrom = false,
  dark = false,
  showBadge = true,
}: {
  price: number;
  priceFrom?: boolean;
  dark?: boolean;
  showBadge?: boolean;
}) {
  const after = discountedSyp(price);
  return (
    <span className={s.priceWrap}>
      {showBadge && <span className={`${dark ? s.pctTagDark : s.pctTag} latin`} dir="ltr">-20%</span>}
      <s className={dark ? s.oldPriceDark : s.oldPrice}>{money(price)}</s>
      <span className={dark ? s.newPriceDark : s.newPrice}>
        {priceFrom ? `من ${money(after)}` : money(after)}
      </span>
    </span>
  );
}

export function DayPromoTag() {
  return <span className={`${s.dayPromoBadge} latin`} dir="ltr">-20%</span>;
}
