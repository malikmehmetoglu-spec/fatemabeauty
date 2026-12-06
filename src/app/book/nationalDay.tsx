"use client";

/**
 * Temporary Syrian National Day campaign on book.fatema.beauty:
 *   - Visible & festive starting 2026-12-06 through 2026-12-15 inclusive (Damascus time),
 *     reverting automatically on 2026-12-16 00:00 Damascus time.
 *   - Consultations paused for 3 days: 2026-12-06 through 2026-12-08 inclusive (back on 2026-12-09).
 *   - 20% discount applies EXCLUSIVELY to session appointments whose date falls in 2026-12-08..2026-12-15.
 *   - Preview override with `?national=1` in the URL.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { dayKey, money } from "@/lib/format";
import s from "./nationalDay.module.css";

export const CAMPAIGN_START = "2026-12-06";
export const NATIONAL_START = "2026-12-08";
export const NATIONAL_END = "2026-12-15";
export const CONSULT_PAUSE_START = "2026-12-06";
export const CONSULT_PAUSE_END = "2026-12-08";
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
  const promoActive = preview || (today >= CAMPAIGN_START && today <= NATIONAL_END);
  const consultPaused = preview || (today >= CONSULT_PAUSE_START && today <= CONSULT_PAUSE_END);

  return { promoActive, consultPaused, preview };
}

function RedStarSvg({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 1.6l2.98 6.32 6.92.86-5.1 4.78 1.34 6.84L12 17.02l-6.14 3.38 1.34-6.84-5.1-4.78 6.92-.86L12 1.6z" />
    </svg>
  );
}

function SparkSvg({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
    </svg>
  );
}

/** Signature animated 3 Red Stars symbol of the Syrian National Flag. */
export function ThreeRedStars({ size = 16 }: { size?: number }) {
  return (
    <span className={s.trio} aria-hidden="true">
      <span className={s.star}><RedStarSvg size={size} /></span>
      <span className={s.star}><RedStarSvg size={Math.round(size * 1.18)} /></span>
      <span className={s.star}><RedStarSvg size={size} /></span>
    </span>
  );
}

const FLOATING_STARS: { top: string; left?: string; right?: string; size: number; dur: string; delay: string; op: number }[] = [
  { top: "12%", right: "5%", size: 18, dur: "8s", delay: "0s", op: 0.52 },
  { top: "22%", left: "6%", size: 22, dur: "9.5s", delay: "1.1s", op: 0.46 },
  { top: "38%", right: "10%", size: 15, dur: "7.8s", delay: "2.2s", op: 0.44 },
  { top: "52%", left: "4%", size: 19, dur: "10.2s", delay: "0.6s", op: 0.42 },
  { top: "68%", right: "4%", size: 17, dur: "8.8s", delay: "3.1s", op: 0.45 },
  { top: "78%", left: "11%", size: 16, dur: "9.2s", delay: "1.8s", op: 0.4 },
  { top: "30%", left: "15%", size: 14, dur: "8.4s", delay: "3.9s", op: 0.38 },
  { top: "60%", right: "14%", size: 14, dur: "9.6s", delay: "4.5s", op: 0.36 },
];

const SPARKLES: { top: string; left?: string; right?: string; size: number; dur: string; delay: string }[] = [
  { top: "16%", left: "12%", size: 11, dur: "3.2s", delay: "0.2s" },
  { top: "28%", right: "8%", size: 13, dur: "3.8s", delay: "1.4s" },
  { top: "48%", right: "16%", size: 10, dur: "2.9s", delay: "0.8s" },
  { top: "72%", left: "8%", size: 12, dur: "3.6s", delay: "2.1s" },
];

/** Ambient floating red stars, trios & golden sparkles decorating the page background. */
export function NationalStarsAmbient() {
  return (
    <div className={s.ambient} aria-hidden="true">
      <div className={s.floatTrio} style={{ top: 20, left: "7%" }}>
        <RedStarSvg size={13} />
        <RedStarSvg size={16} />
        <RedStarSvg size={13} />
      </div>
      <div className={s.floatTrio} style={{ top: 92, right: "8%", animationDelay: "1.6s" }}>
        <RedStarSvg size={12} />
        <RedStarSvg size={15} />
        <RedStarSvg size={12} />
      </div>
      {FLOATING_STARS.map((st, idx) => (
        <span
          key={`star-${idx}`}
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
      {SPARKLES.map((sp, idx) => (
        <span
          key={`sp-${idx}`}
          className={s.sparkleDot}
          style={{
            top: sp.top,
            left: sp.left,
            right: sp.right,
            ["--dur" as string]: sp.dur,
            ["--delay" as string]: sp.delay,
          } as CSSProperties}
        >
          <SparkSvg size={sp.size} />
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
        <div className={s.compactEmblem} aria-hidden="true">
          <div className={s.emblemHalo} />
          <ThreeRedStars size={13} />
        </div>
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
      <div className={s.bannerGlowOrbs} aria-hidden="true">
        <span className={s.bannerSpark} style={{ top: "18%", left: "18%", ["--dur" as string]: "3.1s", ["--delay" as string]: "0.2s" }}>
          <SparkSvg size={10} />
        </span>
        <span className={s.bannerSpark} style={{ bottom: "18%", left: "34%", ["--dur" as string]: "3.8s", ["--delay" as string]: "1.5s" }}>
          <SparkSvg size={8} />
        </span>
        <span className={s.bannerSpark} style={{ top: "24%", right: "26%", ["--dur" as string]: "2.9s", ["--delay" as string]: "0.9s" }}>
          <SparkSvg size={9} />
        </span>
      </div>
      <div className={s.bannerMain}>
        <div className={s.emblemBox} aria-hidden="true">
          <div className={s.emblemHalo} />
          <ThreeRedStars size={18} />
        </div>
        <div>
          <div className={s.bannerKicker}>
            <span className={s.kickerDot} />
            <span>8 ديسمبر • احتفالية اليوم الوطني</span>
          </div>
          <div className={s.bannerTitle}>
            <span>احتفالاً باليوم الوطني السوري</span>
          </div>
          <div className={s.bannerSub}>
            خصم استثنائي <span className={s.bannerHighlight}>20%</span> على جميع جلسات العناية بالبشرة للمواعيد المحجوزة بين <b className={s.bannerHighlight}>8 و15 ديسمبر</b>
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
