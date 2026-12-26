"use client";

/**
 * Public booking link — https://fatema.beauty/book/ and https://book.fatema.beauty/ (for Instagram).
 * No login: visitors only reach rpc public_booking_info / public_slots_level / public_book_level.
 * The link sells sessions + «استشارة» / «مراجعة» with فاطمة طيبة at their link prices (migration 0197);
 * no specialist choice (the server auto-assigns an available specialist; reception can reassign) and only
 * levels 1–2. Bookings land directly as «مؤكد» (source 'public') and the server texts an Arabic SMS confirmation.
 * The server enforces the same rules (migration 0187).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon, Logo } from "@/components/ui";
import { R } from "@/lib/routes";
import { appHref, DOMAIN } from "@/lib/hosts";
import { AR_DAYS, AR_MONTHS, initials } from "@/lib/data";
import { clock, dayKey, money } from "@/lib/format";
import {
  getBookingWeekdays, getPublicInfo, getPublicSlots, icsFile, isStandbySlot, localPhone, nextDays, normalisePhone, publicBook, publicError,
  durationLabel, levelsOfService, pubPrice, vipPrice, type PubInfo, type PubLevel, type PubPerson, type PubResult, type PubService, type PubSlot,
} from "@/lib/db/publicBooking";
import LevelPicker from "./LevelPicker";
import { DayPromoTag, isDiscountDay, NationalDayBanner, NationalStarsAmbient, PromoPrice, useNationalPromo } from "./nationalDay";
import { C } from "@/lib/tokens";
import s from "./book.module.css";
import { PregnancyNotice } from "@/app/services/PregnancyNotice";
import { AlgaePeelingNotice, isAlgaePeeling } from "./AlgaePeelingNotice";
import CardFlow, { FlowPending, usePhoneCards } from "./CardFlow";

type Kind = "session" | "consult";
const DAYS_AHEAD = 90;
const PLACE = "فاطمة بيوتي — مركز العناية بالبشرة";
const dateOf = (k: string) => new Date(`${k}T12:00:00+03:00`);
const weekday = (k: string) => dateOf(k).getUTCDay();
const dayLabel = (k: string) => { const d = dateOf(k); return `${AR_DAYS[weekday(k)]} ${d.getUTCDate()} ${AR_MONTHS[d.getUTCMonth()]}`; };
const hourOf = (iso: string) => Number(clock(iso).slice(0, 2));
/** Link-only catalogue: sessions (levels 1–2, specialist auto-assigned) + the consultations that have a link price
 *  («استشارة» 750، «مراجعة» 250 — with the consultant, level 1 only; migration 0197). */
const LINK_HIDDEN = new Set(["hair-consultation"]);
function linkInfo(i: PubInfo): PubInfo {
  return {
    ...i,
    services: i.services
      .filter((x) => !LINK_HIDDEN.has(x.key) && (!x.is_consultation || (x.link_price != null && !x.is_online)))
      .map((x) => x.is_consultation
        ? { ...x, price: Number(x.link_price), price_from: false,
            levels: (x.levels ?? []).filter((l) => l.level === 1).map((l) => ({ ...l, price: Number(x.link_price) })) }
        : { ...x, levels: (x.levels ?? []).filter((l) => l.level <= 2) }),
    specialists: [],
  };
}

function Ava({ p, size = 38 }: { p: PubPerson; size?: number }) {
  return (
    <span className={s.ava} style={{ width: size, height: size, borderRadius: size / 2 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.photo_url ? <img src={p.photo_url} alt="" /> : initials(p.name)}
    </span>
  );
}

function StepHead({ n, title, sub, done }: { n: number; title: string; sub?: string; done?: boolean }) {
  return (
    <div className={s.stepHead}>
      <span className={`${s.stepNo} ${done ? s.stepNoDone : ""}`}>{done ? <Icon name="check" color="#fff" size={18} stroke={2.4} /> : n}</span>
      <div>
        <div className={s.stepTitle}>{title}</div>
        {sub && <div className={s.stepSub}>{sub}</div>}
      </div>
    </div>
  );
}

export default function PublicBookingPage() {
  const [info, setInfo] = useState<PubInfo | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [now, setNow] = useState<Date | null>(null);

  const [vip, setVip] = useState(false);
  const [kind, setKind] = useState<Kind | null>(null);
  const [service, setService] = useState<PubService | null>(null);
  const [specialist, setSpecialist] = useState<string | null>(null); // null = any
  const [day, setDay] = useState<string | null>(null);
  const [slots, setSlots] = useState<PubSlot[] | null>(null);
  const [slotErr, setSlotErr] = useState("");
  const [time, setTime] = useState<string | null>(null);
  const [levelId, setLevelId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<PubResult | null>(null);
  const phoneCards = usePhoneCards();

  const refs = { 1: useRef<HTMLElement>(null), 2: useRef<HTMLElement>(null), 3: useRef<HTMLElement>(null), 4: useRef<HTMLElement>(null), top: useRef<HTMLDivElement>(null) };
  const goTo = (r: React.RefObject<HTMLElement | HTMLDivElement | null>) => setTimeout(() => r.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);

  const toggleVip = useCallback(() => {
    setVip((v) => !v);
    setTime(null);
    setErr("");
  }, []);

  const load = useCallback(() => {
    setLoadErr("");
    getPublicInfo().then((i) => setInfo(linkInfo(i))).catch((e) => setLoadErr(publicError(e)));
  }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("vip") === "1") setVip(true);
    load();
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const { promoActive, consultPaused } = useNationalPromo(now);
  const sessionServices = useMemo(() => (info?.services ?? []).filter((x) => !x.is_consultation), [info]);
  const consultServices = useMemo(() => (consultPaused ? [] : (info?.services ?? []).filter((x) => x.is_consultation)), [info, consultPaused]);
  useEffect(() => {
    if (consultPaused && kind === "consult") {
      setKind(null);
      setService(null);
      setTime(null);
    }
  }, [consultPaused, kind]);
  const consultReady = !!info?.consultant && consultServices.length > 0;
  const [pubCat, setPubCat] = useState<string | null>(null);
  const sessionCats = useMemo(() => (info?.categories ?? []).filter((c) => sessionServices.some((x) => x.category_id === c.key)), [info, sessionServices]);
  const otherSessions = sessionServices.filter((x) => !sessionCats.some((c) => c.key === x.category_id));
  const curPubCat = pubCat ?? (service && !service.is_consultation ? (sessionCats.some((c) => c.key === service.category_id) ? service.category_id : "") : null) ?? sessionCats[0]?.key ?? "";
  const kindServices = kind === "consult" ? consultServices
    : sessionCats.length ? sessionServices.filter((x) => (curPubCat ? x.category_id === curPubCat : !sessionCats.some((c) => c.key === x.category_id))) : sessionServices;
  // step-1 cards: follow the exact category order configured in admin settings (including consultation category)
  const consultCat = (info?.categories ?? []).find((c) => consultServices.some((x) => x.category_id === c.key)) ?? null;
  const cards: { kind: Kind; key: string; name: string; sub: string; icon: string; count: number; ready: boolean }[] = [];
  for (const c of info?.categories ?? []) {
    const sessCount = sessionServices.filter((x) => x.category_id === c.key).length;
    if (sessCount > 0) {
      cards.push({ kind: "session", key: c.key, name: c.name, sub: c.short_description, icon: c.icon, count: sessCount, ready: true });
    }
    if (consultCat?.key === c.key && consultServices.length > 0 && info?.consultant) {
      cards.push({ kind: "consult", key: c.key, name: c.name, sub: c.short_description, icon: c.icon || "face", count: consultServices.length, ready: consultReady });
    }
  }
  if (otherSessions.length || !sessionCats.length) {
    cards.push({ kind: "session", key: "", name: sessionCats.length ? "جلسات أخرى" : "جلسة عناية", sub: "", icon: "sparkle", count: sessionCats.length ? otherSessions.length : sessionServices.length, ready: sessionServices.length > 0 });
  }
  if (!consultCat && consultServices.length > 0 && info?.consultant) {
    cards.push({ kind: "consult", key: "", name: "استشارة", sub: "", icon: "face", count: consultServices.length, ready: consultReady });
  }
  const svcCat = (info?.categories ?? []).find((c) => c.key === (service?.category_id ?? (kind === "session" ? curPubCat : null))) ?? null;
  // only the specialists who provide the chosen service (from «الخدمات التي تقدّمها» in admin; empty there = all)
  const people = (info?.specialists ?? []).filter((p) => !service || !p.services || p.services.includes(service.key));
  const noProvider = kind === "session" && !!service && (info?.specialists.length ?? 0) > 0 && people.length === 0;
  const chosenPerson = kind === "consult" ? info?.consultant ?? null : people.find((p) => p.id === specialist) ?? null;

  // «مدة الجلسة»: active levels of the chosen service (default = the first, «عادية»); the step shows only when there are 2+
  const levels = levelsOfService(service);
  const level: PubLevel | null = levels.find((l) => l.id === levelId) ?? levels[0] ?? null;
  const hasLevels = levels.length > 1;
  const minutes = level?.minutes ?? service?.minutes ?? 0;
  const rawPrice = service ? (level ? level.price : service.price) : null;
  const priceText = service
    ? (rawPrice != null ? money(vip ? vipPrice(rawPrice) : rawPrice) : pubPrice(service))
    : null;
  const serviceText = service ? `${service.name}${hasLevels && level ? ` · ${level.name}` : ""}${vip ? " · ★ VIP" : ""} · ${durationLabel(minutes)}` : null;
  function pickLevel(id: string) { setLevelId(id); setTime(null); setErr(""); }

  const days = useMemo(() => (now ? nextDays(DAYS_AHEAD) : []), [now?.toDateString()]); // eslint-disable-line react-hooks/exhaustive-deps
  // availability of the chosen day
  const specialistParam = kind === "consult" ? info?.consultant?.id ?? null : specialist;
  // open weekdays follow the team's «أوقات الدوام»: a day is open when someone who does this service works it
  const [wdays, setWdays] = useState<{ key: string; days: number[] } | null>(null);
  const [fullDays, setFullDays] = useState<Set<string>>(() => new Set());
  const [daysChecking, setDaysChecking] = useState(false);
  const wKey = service ? `${service.key}|${specialistParam ?? ""}` : "";
  useEffect(() => {
    if (!service) return;
    let live = true;
    getBookingWeekdays(service.key, specialistParam).then((d) => live && setWdays({ key: wKey, days: d })).catch(() => {});
    return () => { live = false; };
  }, [wKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const openWd = wdays && wdays.key === wKey ? wdays.days : info?.hours.days ?? [];
  const isOpen = (k: string) => openWd.includes(weekday(k));
  // the chosen day closed for this choice (e.g. another specialist) → move to the first open day
  useEffect(() => {
    if (!wdays || wdays.key !== wKey || !service) return;
    if (!day || !wdays.days.includes(weekday(day))) {
      const pick = (promoActive ? days.find((k) => wdays.days.includes(weekday(k)) && isDiscountDay(k)) : null)
        ?? days.find((k) => wdays.days.includes(weekday(k))) ?? null;
      setDay(pick);
      setTime(null);
    }
  }, [wdays]); // eslint-disable-line react-hooks/exhaustive-deps
  const fetchSlots = useCallback(async () => {
    if (!service || !day) return;
    setSlots(null); setSlotErr("");
    try { setSlots(await getPublicSlots(day, service.key, specialistParam, level?.id ?? null, vip)); }
    catch (e) { setSlotErr(publicError(e)); }
  }, [service, day, specialistParam, level?.id, vip]);
  useEffect(() => { fetchSlots(); }, [fetchSlots]);

  // Background check: find all open days that are completely booked (0 available slots) in one clean pass
  useEffect(() => {
    setFullDays(new Set());
    if (!service || !days.length) { setDaysChecking(false); return; }
    let cancelled = false;
    setDaysChecking(true);
    const openList = days.filter((k) => openWd.includes(weekday(k)));
    (async () => {
      const allFull: string[] = [];
      for (let i = 0; i < openList.length && !cancelled; i += 15) {
        const batch = openList.slice(i, i + 15);
        const res = await Promise.all(
          batch.map(async (k) => {
            try {
              const list = await getPublicSlots(k, service.key, specialistParam, level?.id ?? null, vip);
              const tNow = Date.now();
              const hasFree = list.some((x) => x.available && new Date(x.starts_at).getTime() > tNow);
              return hasFree ? null : k;
            } catch { return null; }
          }),
        );
        if (cancelled) return;
        for (const x of res) if (x) allFull.push(x);
      }
      if (cancelled) return;
      const fullSet = new Set(allFull);
      setFullDays(fullSet);
      setDaysChecking(false);
      if (day && fullSet.has(day)) {
        const firstFree = days.find((k) => !fullSet.has(k) && openWd.includes(weekday(k))) ?? null;
        setDay(firstFree);
        setTime(null);
      }
    })();
    return () => { cancelled = true; };
  }, [service?.key, specialistParam, level?.id, vip, days.length, openWd.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const shownDays = useMemo(() => days.filter((k) => !fullDays.has(k)), [days, fullDays]);

  const visibleSlots = (slots ?? []).filter((x) => !now || new Date(x.starts_at).getTime() > now.getTime());
  const freeCount = visibleSlots.filter((x) => x.available).length;
  const parts = [
    { label: "صباحاً", list: visibleSlots.filter((x) => hourOf(x.starts_at) < 12) },
    { label: "بعد الظهر", list: visibleSlots.filter((x) => hourOf(x.starts_at) >= 12 && hourOf(x.starts_at) < 17) },
    { label: "مساءً", list: visibleSlots.filter((x) => hourOf(x.starts_at) >= 17) },
  ].filter((p) => p.list.length);

  const firstDefaultDay = () => (promoActive ? days.find((k) => isOpen(k) && isDiscountDay(k)) : null) ?? days.find(isOpen) ?? null;

  function pickCard(k: Kind, cat: string) {
    setKind(k); setTime(null); setErr("");
    if (k === "session") setPubCat(cat);
    const list = k === "consult" ? consultServices : sessionCats.length ? sessionServices.filter((x) => (cat ? x.category_id === cat : !sessionCats.some((c) => c.key === x.category_id))) : sessionServices;
    const only = list.length === 1 ? list[0] : null;
    setService(only); setSpecialist(null); setLevelId(levelsOfService(only)[0]?.id ?? null);
    if (only) { if (!day) setDay(firstDefaultDay()); goTo(k === "consult" ? refs[2] : refs[1]); }
    else goTo(refs[1]);
  }
  function pickService(x: PubService) {
    if (x.key !== service?.key) setLevelId(levelsOfService(x)[0]?.id ?? null);
    setService(x); setTime(null); setErr("");
    const sp = info?.specialists.find((p) => p.id === specialist);
    if (sp?.services && !sp.services.includes(x.key)) setSpecialist(null);
    if (!day) setDay(firstDefaultDay());
    if (kind === "consult" || !(info?.specialists ?? []).some((p) => !p.services || p.services.includes(x.key))) goTo(refs[2]);
  }
  function pickSpecialist(id: string | null) { setSpecialist(id); setTime(null); goTo(refs[2]); }
  const [standbyAck, setStandbyAck] = useState(false);
  const isStandby = isStandbySlot(service?.key, time);
  useEffect(() => { setStandbyAck(false); }, [time, service?.key]);

  function pickDay(k: string) { setDay(k); setTime(null); setErr(""); goTo(refs[3]); }
  function pickTime(iso: string) { setTime(iso); setErr(""); goTo(refs[4]); }

  async function submit() {
    setErr("");
    if (!service || !time) return;
    if (name.trim().length < 2) { setErr("اكتبي اسمكِ (حرفان على الأقل)."); return; }
    const ph = normalisePhone(phone);
    if (!ph) { setErr("اكتبي رقم موبايل سوري صحيحاً، مثل 0991 234 567."); return; }
    if (isStandby && !standbyAck) { setErr("يرجى تأكيد الموافقة على شروط «موعد الانتظار» قبل تثبيت الحجز."); return; }
    setBusy(true);
    try {
      const r = await publicBook({ service: service.key, starts: time, specialist: specialistParam, name: name.trim(), phone: ph, note: note.trim(), level: level?.id ?? null, vip });
      setResult(r);
      goTo(refs.top);
    } catch (e) {
      const m = publicError(e);
      setErr(m);
      if (/taken|slot taken/.test(e instanceof Error ? e.message : "")) { setTime(null); fetchSlots(); }
    } finally { setBusy(false); }
  }

  function downloadIcs() {
    if (!result) return;
    const blob = new Blob([icsFile(result, PLACE)], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "fatema-beauty-appointment.ics";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function restart() {
    setResult(null); setKind(null); setService(null); setLevelId(null); setSpecialist(null); setDay(null); setTime(null); setNote(""); setErr(""); setStandbyAck(false);
    fetchSlots();
  }

  const step1Done = !!service;
  const baseNumericPrice = service ? (level ? level.price : service.price) : null;
  const summaryDiscounted = !vip && promoActive && !!service && !service.is_consultation && isDiscountDay(day) && baseNumericPrice != null && baseNumericPrice > 0;
  const summaryPriceDark: ReactNode = summaryDiscounted ? <PromoPrice price={baseNumericPrice!} dark /> : priceText;
  const summaryPriceLight: ReactNode = summaryDiscounted ? <PromoPrice price={baseNumericPrice!} /> : priceText;
  const summary: [string, string, ReactNode][] = [
    ...(vip ? [["sparkle", "نوع الحجز", "★ VIP (×1.7)"] as [string, string, ReactNode]] : []),
    ...(isStandby ? [["clock", "نوع الدور", "موعد انتظار (على الدور)"] as [string, string, ReactNode]] : []),
    ["sparkle", "الفئة", kind ? (kind === "consult" ? consultCat?.name ?? "استشارة" : sessionCats.find((c) => c.key === curPubCat)?.name ?? "جلسة عناية") : null],
    ["drop", "الخدمة", serviceText],
    ["cal", "اليوم", day && service ? dayLabel(day) : null],
    ["clock", "الساعة", time ? `${clock(time)} بتوقيت حمص${isStandby ? " · موعد انتظار" : ""}` : null],
    ["wallet", "السعر", summaryPriceDark],
  ];
  const mobileSummaryRows: [string, string, ReactNode][] = [
    ...summary.slice(0, -1),
    ["wallet", "السعر", summaryPriceLight],
  ];

  const contact = info?.centre?.whatsapp || info?.centre?.phone || null;
  const waLink = info?.centre?.whatsapp ? `https://wa.me/${info.centre.whatsapp.replace(/\D/g, "")}` : null;
  const siteHref = typeof window !== "undefined" && window.location.hostname.endsWith(DOMAIN) ? `https://${DOMAIN}/` : R.Site;

  // phones: card deck (CardFlow.tsx) — same state and rules; BOOKING_MOBILE_FLOW = "classic" or ?classic=1 restores the layout below
  const cardView = <CardFlow ctx={{
    info, loadErr, load, now, kind, service, levels, level, hasLevels, minutes, priceText, pickLevel, specialist, day, time, slots, slotErr, name, setName, phone, setPhone, note, setNote, busy, err, setErr, result,
    cards, curPubCat, consultCat, sessionCats, sessionServices, consultServices, kindServices, svcCat, people, noProvider, chosenPerson,
    days: daysChecking ? [] : shownDays, isOpen, visibleSlots, freeCount, parts, pickCard, pickService, pickSpecialist, pickDay, pickTime, submit, downloadIcs, restart, fetchSlots,
    contact, waLink, siteHref, promoActive, vip, toggleVip, isStandby, standbyAck, setStandbyAck,
  }} />;
  if (phoneCards) return cardView;

  const classicView = (
    <div className={s.page} dir="rtl">
      <div className={s.halo1} aria-hidden />
      <div className={s.halo2} aria-hidden />
      {promoActive && <NationalStarsAmbient />}
      <div className={s.wrap} ref={refs.top} style={{ position: "relative", zIndex: 1 }}>
        <header className={s.nav}>
          <span aria-label="فاطمة بيوتي"><Logo height={54} /></span>
          {now && <span className={s.clockChip}><Icon name="clock" size={17} color={C.accentMid} /><span>الآن في حمص</span><b className="latin">{clock(now)}</b></span>}
        </header>

        {promoActive && !result && <NationalDayBanner />}

        {result ? (
          <section className={s.done} aria-live="polite">
            <div className={s.doneMark}><Icon name="check" color="#fff" size={40} stroke={2.4} /></div>
            <h1 className={s.doneTitle}>تم تأكيد حجزكِ{result.vip ? " ★ VIP" : result.standby ? " (موعد انتظار)" : ""}</h1>
            <p className={s.doneText}>موعدكِ <b style={{ color: C.accent }}>{dayLabel(dayKey(new Date(result.starts_at)))}</b> الساعة <b className="latin" style={{ color: C.accent }}>{clock(result.starts_at)}</b> بتوقيت حمص. ستصلكِ رسالة تأكيد على الرقم <b className="latin" dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap" }}>{localPhone(result.phone || phone)}</b></p>
            <div className={`${s.miniSum} ${s.doneCard}`}>
              <div className={s.miniRow}><span>الحالة</span><span style={{ color: result.vip ? "#9A7526" : result.standby ? "#8A5A12" : C.accent, fontWeight: 700 }}>{result.vip ? "مؤكد · ★ VIP" : result.standby ? "مؤكد · موعد انتظار (على الدور)" : "مؤكد"}</span></div>
              <div className={s.miniRow}><span>الجلسة</span><span>{result.service}</span></div>
              {result.level && <div className={s.miniRow}><span>المستوى</span><span>{result.level}</span></div>}
              <div className={s.miniRow}><span>اليوم</span><span>{dayLabel(dayKey(new Date(result.starts_at)))}</span></div>
              <div className={s.miniRow}><span>الساعة</span><span>{clock(result.starts_at)} · {durationLabel(result.minutes)}</span></div>
              {(() => {
                const rDay = dayKey(new Date(result.starts_at));
                const origP = baseNumericPrice ?? result.price ?? null;
                const disc = !result.vip && promoActive && !result.consult && isDiscountDay(rDay) && origP != null && origP > 0;
                if (disc) return <div className={s.miniRow}><span>السعر</span><span><PromoPrice price={origP} /></span></div>;
                return result.price != null && result.price > 0 ? <div className={s.miniRow}><span>السعر</span><span>{money(result.price)}</span></div> : null;
              })()}
            </div>
            <div className={s.note} style={{ marginTop: 14, textAlign: "start" }}>الدفع في المركز قبل بدء الجلسة. نرجو الحضور قبل الموعد بعشر دقائق.</div>
            <button type="button" className={s.again} onClick={restart}>حجز موعد آخر</button>
          </section>
        ) : (
          <>
            <section className={s.hero}>
              <h1 className={s.h1}>احجزي <em>موعدكِ</em> في دقيقة</h1>
              <p className={s.lead}>اختاري الجلسة ومستواها ثم اليوم والساعة — الأوقات المعروضة حقيقية ومحدّثة لحظة بلحظة بتوقيت حمص، ويُثبَّت حجزكِ فوراً.</p>
            </section>

            {loadErr && (
              <div className={s.empty}>
                <div className={s.stepTitle}>تعذّر تحميل المواعيد</div>
                <p className={s.doneText} style={{ marginTop: 8 }}>{loadErr}</p>
                <button type="button" className={s.btnPrimary} style={{ marginTop: 18, flex: "none", width: "100%" }} onClick={load}><Icon name="refresh" color="#fff" size={18} />أعيدي المحاولة</button>
              </div>
            )}
            {!info && !loadErr && <div className={s.empty}><div className={s.stepSub}>جارٍ تحميل الخدمات والأوقات…</div></div>}

            {info && info.services.length === 0 && (
              <div className={s.empty}>
                <span className={s.stepNo} style={{ margin: "0 auto 14px", width: 56, height: 56, borderRadius: 28 }}><Icon name="cal" size={26} color={C.accent} /></span>
                <div className={s.stepTitle}>الحجز من الرابط يفتح قريباً</div>
                <p className={s.doneText} style={{ marginTop: 8 }}>نجهّز قائمة الجلسات وأوقاتها. {contact ? "إلى ذلك الحين يسعدنا حجز موعدكِ عبر الهاتف أو واتساب." : "عودي إلينا قريباً، أو زوري موقعنا لمعرفة المزيد."}</p>
                <div className={s.doneBtns}>
                  {waLink && <a className={s.btnPrimary} href={waLink} target="_blank" rel="noreferrer"><Icon name="msg" color="#fff" size={19} />راسلينا على واتساب</a>}
                  {info.centre?.phone && <a className={s.btnGhost} href={`tel:${info.centre.phone}`}><Icon name="phone" color={C.accent} size={19} /><span className="latin" dir="ltr">{info.centre.phone}</span></a>}
                </div>
              </div>
            )}

            {info && info.services.length > 0 && (
              <div className={s.grid}>
                <aside className={s.aside} aria-label="ملخص الحجز">
                  <Summary rows={summary} />
                  <div className={s.trust}>
                    <span><Icon name="shield" size={17} />نستخدم رقمكِ لتأكيد الموعد فقط</span>
                    <span><Icon name="msg" size={17} />يُثبَّت الحجز فوراً وتصلكِ رسالة تأكيد</span>
                  </div>
                </aside>

                <div className={s.main}>
                  {/* 1 — kind, service, specialist */}
                  <section className={s.step} ref={refs[1]}>
                    <StepHead n={1} title="اختاري جلستكِ" sub="من فئات العناية في المركز" done={step1Done} />
                    <button
                      type="button"
                      onClick={toggleVip}
                      aria-pressed={vip}
                      style={{
                        width: "100%",
                        marginBottom: 14,
                        padding: "13px 16px",
                        borderRadius: 22,
                        border: vip ? "1.5px solid #C9A24B" : "1.5px dashed #EBD9A8",
                        background: vip ? "linear-gradient(145deg, #FFF8E6, #F6E5B8)" : "#FBF7EC",
                        color: "#7A5B14",
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        textAlign: "right",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <span style={{ width: 38, height: 38, borderRadius: 19, flexShrink: 0, background: vip ? "#C9A24B" : "#F3E4BE", color: vip ? "#FFFFFF" : "#9A7526", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800 }}>★</span>
                      <span style={{ flex: 1, minWidth: 0, lineHeight: 1.45 }}>
                        <span style={{ display: "block", fontSize: 15, fontWeight: 800 }}>حجز VIP {vip ? "· مفعّل" : ""}</span>
                        <span style={{ display: "block", fontSize: 12.5, color: "#8A6A1E" }}>أولوية الحجز من المواعيد الاحتياطية اليومية · السعر <span className="latin" dir="ltr">×1.7</span></span>
                      </span>
                      <span style={{ height: 32, padding: "0 14px", borderRadius: 16, background: vip ? "#9A7526" : "#FFFFFF", color: vip ? "#FFFFFF" : "#9A7526", border: "1px solid #E2C77E", fontSize: 12.5, fontWeight: 700, display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }}>
                        {vip ? "مفعّل ✓" : "تفعيل VIP"}
                      </span>
                    </button>
                    <div className={s.kinds}>
                      {cards.map((c) => {
                        const on = kind === c.kind && (c.kind === "consult" || curPubCat === c.key);
                        const dark = c.kind === "consult";
                        const n = c.count;
                        return (
                          <button key={c.kind + c.key} type="button" className={`${s.kind} ${dark ? s.kindDark : ""} ${on ? s.kindOn : ""}`} onClick={() => pickCard(c.kind, c.key)} disabled={!c.ready} aria-pressed={on}>
                            {on && <span className={s.kindCheck}><Icon name="check" color={dark ? C.accent : "#fff"} size={16} stroke={2.6} /></span>}
                            <span className={s.kindIcon}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              {dark && info.consultant?.photo_url ? <img src={info.consultant.photo_url} alt="" /> : <Icon name={c.icon} size={24} color={dark ? "#fff" : C.accentMid} />}
                            </span>
                            <div>
                              <div className={s.kindTitle}>{c.name}</div>
                              <div className={s.kindText}>{!c.ready ? "غير متاحة حالياً" : dark && info.consultant ? `مع ${info.consultant.name}${c.sub ? ` — ${c.sub}` : ""}` : c.sub || `${n === 1 ? "خدمة واحدة" : n === 2 ? "خدمتان" : `${n} ${n < 11 ? "خدمات" : "خدمة"}`} مع أخصائيات المركز`}</div>
                            </div>
                            {!c.ready && <span className={s.soonTag}>قريباً</span>}
                          </button>
                        );
                      })}
                    </div>

                    {kind && kindServices.length > 1 && (
                      <>
                        <div className={s.subHead}>{kind === "consult" ? "اختاري نوع الاستشارة" : "اختاري الجلسة"}</div>
                        <div className={s.services}>
                          {kindServices.map((x) => (
                            <button key={x.key} type="button" className={`${s.svc} ${service?.key === x.key ? s.svcOn : ""}`} onClick={() => pickService(x)} aria-pressed={service?.key === x.key}>
                              <span className={s.svcName}>{x.name}</span>
                              {x.description && <span className={s.svcDesc}>{x.description}</span>}
                              <span className={s.svcMeta}>
                                <span>{x.minutes} دقيقة</span>
                                <b>
                                  {x.price == null
                                    ? "السعر عند الاستفسار"
                                    : vip
                                      ? `${money(vipPrice(x.price))} ★`
                                      : promoActive && !x.is_consultation && x.price > 0
                                        ? <PromoPrice price={x.price} priceFrom={x.price_from} />
                                        : pubPrice(x)}
                                </b>
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}

                    {service && hasLevels && (
                      <>
                        <div className={s.subHead}>مستوى الجلسة</div>
                        <LevelPicker levels={vip ? levels.map((l) => ({ ...l, price: vipPrice(l.price) })) : levels} value={level?.id ?? null} onChange={pickLevel} discountActive={!vip && promoActive && !service.is_consultation} />
                      </>
                    )}
                    {svcCat?.not_for_pregnant && <PregnancyNotice style={{ marginTop: 14 }} />}
                    {isAlgaePeeling(service) && <AlgaePeelingNotice style={{ marginTop: 14 }} />}
                    {noProvider && (
                      <div className={s.note} style={{ marginTop: 18 }}>
                        لا تتوفّر أخصائية لهذه الجلسة حالياً. اختاري جلسة أخرى{contact ? " أو تواصلي معنا لنرتّب موعدكِ" : ""}.
                      </div>
                    )}
                    {kind === "consult" && info.consultant && service && (
                      <div className={s.fixed} style={{ marginTop: 18 }}>
                        <Ava p={info.consultant} size={44} />
                        <div><div className={s.svcName}>{info.consultant.name}</div><div className={s.stepSub}>{info.consultant.title || "استشارية العناية بالبشرة"} · {service.name}</div></div>
                      </div>
                    )}
                  </section>

                  {/* 2 — day */}
                  {service && !noProvider && (
                    <section className={s.step} ref={refs[2]}>
                      <StepHead n={2} title="اختاري اليوم" sub="خلال الثلاثة أشهر القادمة" done={!!day && !!time} />
                      {daysChecking ? (
                        <div className={s.stepSub}>جارٍ التحقق من الأيام المتاحة…</div>
                      ) : (
                      <div className={s.days}>
                        {shownDays.map((k) => {
                          const open = isOpen(k);
                          const clinicOpen = info?.hours.days.includes(weekday(k)) ?? true;
                          const offLabel = clinicOpen ? "محجوز" : "مغلق";
                          const d = dateOf(k);
                          return (
                            <button key={k} type="button" disabled={!open} className={`${s.day} ${day === k ? s.dayOn : ""}`} onClick={() => pickDay(k)} aria-pressed={day === k}>
                              <span className={s.dayName}>{k === dayKey(now ?? new Date()) ? "اليوم" : AR_DAYS[weekday(k)]}</span>
                              <span className={`${s.dayNum} latin`}>{d.getUTCDate()}</span>
                              {open ? (
                                <>
                                  <span className={s.dayMon}>{AR_MONTHS[d.getUTCMonth()]}</span>
                                  {promoActive && !service.is_consultation && isDiscountDay(k) && <DayPromoTag />}
                                </>
                              ) : (
                                <span className={s.closedTag}>{offLabel}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                      )}
                    </section>
                  )}

                  {/* 3 — time */}
                  {service && !noProvider && day && (
                    <section className={s.step} ref={refs[3]}>
                      <StepHead n={3} title="اختاري الساعة" sub={`${dayLabel(day)} · مدة الجلسة ${durationLabel(minutes)}`} done={!!time} />
                      <div className={s.legend}>
                        <span><i className={s.lgFree} />متاح</span>
                        <span><i className={s.lgBusy} />محجوز</span>
                        {service?.key === "follow-up" && <span><i style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: "#FFF3D1", border: "1.5px dashed #D9A441", marginLeft: 5, verticalAlign: "middle" }} />موعد انتظار</span>}
                      </div>
                      {slotErr && <div className={s.err}>{slotErr}</div>}
                      {!slots && !slotErr && <div className={s.stepSub}>جارٍ التحقق من الأوقات…</div>}
                      {slots && visibleSlots.length === 0 && <div className={s.note}>انتهت مواعيد هذا اليوم. اختاري يوماً آخر.</div>}
                      {slots && visibleSlots.length > 0 && freeCount === 0 && <div className={s.note} style={{ marginBottom: 12 }}>هذا اليوم مكتمل الحجز{kind === "session" && specialist ? " مع الأخصائية المختارة — جرّبي «أي أخصائية متاحة» أو" : "،"} اختاري يوماً آخر.</div>}
                      {parts.map((p) => (
                        <div key={p.label}>
                          <div className={s.part}>{p.label}</div>
                          <div className={s.slots}>
                            {p.list.map((x) => {
                              const sb = isStandbySlot(service?.key, x.starts_at);
                              const on = time === x.starts_at;
                              return (
                                <button key={x.starts_at} type="button" disabled={!x.available} className={`${s.slot} ${on ? s.slotOn : ""}`}
                                  style={sb && !on ? { background: "#FFF8E6", border: "1.5px dashed #D9A441", color: "#8A5A12" } : undefined}
                                  onClick={() => pickTime(x.starts_at)} aria-pressed={on} aria-label={x.available ? (sb ? `موعد انتظار الساعة ${clock(x.starts_at)}` : `الساعة ${clock(x.starts_at)}`) : `الساعة ${clock(x.starts_at)} محجوزة`}>
                                  <span className={`${s.slotT} latin`}>{clock(x.starts_at)}</span>
                                  {sb && x.available && <span style={{ fontSize: 10.5, fontWeight: 700, color: on ? "#fff" : "#9E6A12" }}>موعد انتظار</span>}
                                  {!x.available && <span className={s.slotBusy}>محجوز</span>}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </section>
                  )}

                  {/* 4 — details */}
                  {service && !noProvider && day && time && (
                    <section className={s.step} ref={refs[4]}>
                      <StepHead n={4} title="بياناتكِ" sub="الاسم ورقم الموبايل السوري مطلوبان — تصلكِ رسالة التأكيد عليه" />
                      <div className={s.mobileSummary}>
                        <div className={s.miniSum}>
                          {mobileSummaryRows.filter((r) => r[2]).map((r) => <div key={r[1]} className={s.miniRow}><span>{r[1]}</span><span>{r[2]}</span></div>)}
                        </div>
                      </div>
                      <div className={s.form}>
                        <label className={s.field}>
                          <span className={s.label}>الاسم الكامل</span>
                          <input className={s.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" placeholder="اكتبي اسمكِ" />
                        </label>
                        <label className={s.field}>
                          <span className={s.label}>رقم الموبايل</span>
                          <input className={`${s.input} latin`} value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" inputMode="tel" type="tel" autoComplete="tel" placeholder="09xx xxx xxx" maxLength={20} style={{ textAlign: "right" }} />
                        </label>
                        <label className={`${s.field} ${s.fieldWide}`}>
                          <span className={s.label}>ملاحظة (اختياري)</span>
                          <textarea className={s.area} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="أي شيء تودّين أن نعرفه قبل الجلسة" />
                        </label>
                      </div>
                      {isStandby && (
                        <div style={{ margin: "14px 0", padding: "12px 14px", borderRadius: 12, background: "#FFF8E6", border: "1.5px solid #E5B95C", color: "#6E470A" }}>
                          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>تنبيه: هذا «موعد انتظار» (على الدور)</div>
                          <div style={{ fontSize: 13, lineHeight: 1.65, marginBottom: 10 }}>
                            المواعيد الأساسية في هذه الساعة محجوزة بالكامل، لذلك يُسجَّل هذا الموعد كموعد انتظار إضافي للمراجعة، وسيكون دخولكِ على الدور بعد المواعيد المحجوزة مسبقاً.
                          </div>
                          <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer", fontSize: 13.5, fontWeight: 600 }}>
                            <input type="checkbox" checked={standbyAck} onChange={(e) => setStandbyAck(e.target.checked)} style={{ marginTop: 3, width: 17, height: 17, accentColor: "#B67D1A", flexShrink: 0 }} />
                            <span>أعلم وأوافق على أن هذا الموعد هو «موعد انتظار» وسيكون دخولي على الدور بسبب وجود حجوزات مسبقة قبلي.</span>
                          </label>
                        </div>
                      )}
                      {err && <div className={s.err} role="alert">{err}</div>}
                      <button type="button" className={s.confirm} onClick={submit} disabled={busy || (isStandby && !standbyAck)}>
                        {busy ? "جارٍ الحجز…" : <><Icon name="calcheck" color="#fff" size={21} />ثبّتي الموعد</>}
                      </button>
                      <div className={s.hint} style={{ textAlign: "center", marginTop: 10 }}>بالضغط على «ثبّتي الموعد» يُثبَّت حجزكِ مباشرة وتصلكِ رسالة تأكيد. الدفع في المركز قبل الجلسة.</div>
                    </section>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        <footer className={s.foot}>
          <span>© {now?.getFullYear() ?? ""} Fatema Beauty — Skin Care Center</span>
        </footer>
      </div>
    </div>
  );
  // before mount the width is unknown: CSS shows the deck on phones and the classic layout above 768px (no flash)
  return phoneCards === null ? <FlowPending cards={cardView} classic={classicView} /> : classicView;
}

function Summary({ rows }: { rows: [string, string, ReactNode][] }) {
  return (
    <div className={s.sum}>
      <div className={s.sumGlow} aria-hidden />
      <div className={s.sumTitle}>ملخص موعدكِ</div>
      <div className={s.sumRows}>
        {rows.map(([icon, label, value]) => (
          <div key={label} className={s.sumRow}>
            <span className={s.sumIcon}><Icon name={icon} color="#fff" size={17} /></span>
            <div style={{ minWidth: 0 }}>
              <div className={s.sumLabel}>{label}</div>
              <div className={`${s.sumValue} ${value ? "" : s.sumEmpty}`}>{value ?? "—"}</div>
            </div>
          </div>
        ))}
      </div>
      <div className={s.sumFoot}>يُثبَّت الموعد فوراً وتصلكِ رسالة تأكيد. الدفع في المركز قبل الجلسة.</div>
    </div>
  );
}

