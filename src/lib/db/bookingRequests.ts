"use client";

/**
 * Booking requests from the public link (book.fatema.beauty): they arrive as status 'pending', source 'public'.
 * Owner / admin / reception approve or reject them (rpc approve_booking / reject_booking) and send the
 * confirmation on WhatsApp (wa.me link; rpc mark_confirm_sent stamps appointments.confirm_sent_at).
 */
import { supabase } from "@/lib/supabase/client";
import type { Tables } from "@/lib/supabase/database.types";
import { arDate, clock, dayKey } from "@/lib/format";
import { dateOfKey, type Appointment } from "./appointments";
import { invalidate, must, revalidate } from "./query";

const SEL = "*, service:services(name,short_name,minutes), room:rooms(name), specialist:staff(id,name,title,photo_url), patient:patients(id,name,file_no,phone)";

/** Roles that may approve / reject / send the confirmation. Specialists and the accountant only read. */
export const canConfirm = (staff: Pick<Tables<"staff">, "role"> | null | undefined) =>
  !!staff && (staff.role === "owner" || staff.role === "admin" || staff.role === "reception");

/** Every pending request that has not passed yet (oldest first by visit time). */
export async function listPending() {
  const since = new Date(Date.now() - 12 * 3600e3).toISOString();
  return must(await supabase.from("appointments").select(SEL).eq("status", "pending").gte("starts_at", since).order("starts_at")) as unknown as Appointment[];
}

export async function pendingCount() {
  const since = new Date(Date.now() - 12 * 3600e3).toISOString();
  const { count, error } = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("status", "pending").gte("starts_at", since);
  if (error) throw error;
  return count ?? 0;
}

/** Recently confirmed upcoming visits — to send / resend the WhatsApp confirmation. */
export async function listRecentConfirmed() {
  return must(await supabase.from("appointments").select(SEL).eq("status", "confirmed").gte("starts_at", new Date().toISOString())
    .order("starts_at").limit(40)) as unknown as Appointment[];
}

export type MessageAppointment = Appointment & { prior_no_shows?: number };

/** «رسائل المواعيد» queues: every upcoming confirmed / pending visit (not walk-ins), soonest first. */
export async function listUpcomingForMessages(): Promise<MessageAppointment[]> {
  const list = must(await supabase.from("appointments").select(SEL).in("status", ["confirmed", "pending"]).neq("source", "walk_in")
    .gte("starts_at", new Date().toISOString()).order("starts_at").limit(400)) as unknown as Appointment[];
  const ids = Array.from(new Set(list.map((a) => a.patient_id).filter((id): id is string => !!id)));
  if (!ids.length) return list;
  const counts = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("appointments").select("patient_id").in("patient_id", ids.slice(i, i + 200)).eq("status", "no_show");
    for (const r of data ?? []) {
      if (r.patient_id) counts.set(r.patient_id, (counts.get(r.patient_id) ?? 0) + 1);
    }
  }
  return list.map((a) => ({ ...a, prior_no_shows: a.patient_id ? (counts.get(a.patient_id) ?? 0) : 0 }));
}

export async function approveBooking(id: string) {
  const { error } = await supabase.rpc("approve_booking", { p_id: id });
  if (error) throw error;
  invalidate("appointments"); invalidate("booking-requests");
}

export async function rejectBooking(id: string, reason: string) {
  const { error } = await supabase.rpc("reject_booking", { p_id: id, p_reason: reason });
  if (error) throw error;
  invalidate("appointments"); invalidate("booking-requests");
}

export async function markConfirmSent(id: string) {
  const { error } = await supabase.rpc("mark_confirm_sent", { p_id: id });
  if (error) console.warn("[mark_confirm_sent]", error);
  invalidate("appointments"); invalidate("booking-requests");
}

/* ---------- WhatsApp ---------- */

export type Centre = { name?: string; name_ar?: string; phone?: string | null; whatsapp?: string | null; address?: string | null; location?: string | null; map_url?: string | null };

export async function getCentre(): Promise<Centre> {
  const row = must(await supabase.from("settings").select("value").eq("key", "centre").maybeSingle());
  return (row?.value ?? {}) as Centre;
}

/** "+963 991 234 567" / "0991…" → "963991234567" for wa.me; null if there is no usable number. */
export function waNumber(phone?: string | null) {
  let d = (phone ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "963" + d.slice(1);
  else if (d.length === 9 && d.startsWith("9")) d = "963" + d;
  return d.length >= 10 ? d : null;
}

export function waLink(phone: string | null | undefined, text: string) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}

const firstName = (n?: string | null) => (n ?? "").trim().replace(/\s+/g, " ");
const when = (iso: string) => `${arDate(dateOfKey(dayKey(new Date(iso))), { year: true })} الساعة ${clock(iso)}`;
const contactLines = (c: Centre) => {
  const out: string[] = [];
  const where = c.address || c.location;
  if (where) out.push(`العنوان: ${where}`);
  if (c.map_url) out.push(`الموقع على الخريطة: ${c.map_url}`);
  if (c.phone) out.push(`للتواصل: ${c.phone}`);
  return out;
};

/** Confirmation message (Damascus date/time, Arabic, feminine). */
export function confirmText(a: Appointment, c: Centre) {
  const nm = firstName(a.patient?.name || a.walk_in_name);
  return [
    `مرحباً ${nm}،`.replace(" ،", "،"),
    "تم استلام طلب حجزكِ، ويسعدنا تأكيد موعدكِ في مركز Fatema Beauty",
    "",
    `الخدمة: ${a.service?.name ?? ""}`,
    ...(a.specialist ? [`مع: ${a.specialist.name}`] : []),
    `الموعد: ${when(a.starts_at)} (بتوقيت دمشق)`,
    ...contactLines(c),
    "",
    "نرجو الحضور قبل الموعد بـ 10 دقائق.",
    "لتعديل الموعد أو إلغائه يكفي الرد على هذه الرسالة.",
    "بانتظاركِ",
  ].join("\n");
}

/** Reminder before the visit: asks her to confirm attendance or tell us if she cancels / changes. */
export function reminderText(a: Appointment, c: Centre, hasPriorNoShow = false) {
  const nm = firstName(a.patient?.name || a.walk_in_name);
  return [
    `مرحباً ${nm}،`.replace(" ،", "،"),
    "نذكّركِ بموعدكِ في مركز Fatema Beauty",
    "",
    `الخدمة: ${a.service?.name ?? ""}`,
    ...(a.specialist ? [`مع: ${a.specialist.name}`] : []),
    `الموعد: ${when(a.starts_at)} (بتوقيت دمشق)`,
    ...contactLines(c),
    "",
    "نرجو تأكيد حضوركِ بالرد على هذه الرسالة،",
    "وفي حال رغبتِ بالإلغاء أو تغيير الموعد يرجى إخبارنا مسبقاً ليتسنّى لنا منح الموعد لعميلة أخرى.",
    ...(hasPriorNoShow ? ["ملاحظة لطيفة: نودّ تنبيهكِ إلى أن عدم الحضور للموعد دون اعتذار مسبق قد يحرمنا للأسف من إمكانية تثبيت حجوزات جديدة لكِ مستقبلاً."] : []),
    "بانتظاركِ",
  ].join("\n");
}

/** Apology when a request cannot be accepted. */
export function apologyText(a: Appointment, reason: string, c: Centre) {
  const nm = firstName(a.patient?.name || a.walk_in_name);
  return [
    `مرحباً ${nm}،`.replace(" ،", "،"),
    `شكراً لاختياركِ مركز Fatema Beauty. نعتذر، لم نتمكّن من تثبيت طلب حجزكِ لـ«${a.service?.name ?? "الخدمة"}» يوم ${when(a.starts_at)}${reason.trim() ? ` (${reason.trim()})` : ""}.`,
    "يسعدنا اقتراح موعد آخر يناسبكِ — ردّي على هذه الرسالة بالوقت الأنسب لكِ.",
    ...contactLines(c),
  ].join("\n");
}

export const greetText = (name?: string | null) => `مرحباً ${firstName(name)}، معكِ مركز Fatema Beauty`.replace("مرحباً ،", "مرحباً،");

/* ---------- SMS & in-app (three confirmation channels) ---------- */

export type ConfirmKind = "confirm" | "apology" | "reminder";
export type Channel = "whatsapp" | "sms" | "app";
/** {whatsapp?: iso, sms?: iso, app?: iso} for this kind, from appointments.confirm_channels. */
export function sentChannels(a: Pick<Appointment, "confirm_channels" | "confirm_sent_at">, kind: ConfirmKind): Partial<Record<Channel, string>> {
  const all = (a.confirm_channels ?? {}) as Record<string, Partial<Record<Channel, string>>>;
  const out = { ...(all[kind] ?? {}) };
  if (kind === "confirm" && a.confirm_sent_at && !out.whatsapp) out.whatsapp = a.confirm_sent_at;
  return out;
}

const SMS_MAX = 134; // two Arabic (UCS-2) segments of 67 characters
const shortWhen = (iso: string) => {
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Damascus" }));
  const day = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"][d.getDay()];
  return `${day} ${d.getDate()}/${d.getMonth() + 1} الساعة ${clock(iso)}`;
};
/** Fits a message into max SMS segments by shortening the service name first. */
function fitSms(build: (svc: string) => string, svc: string, maxLen = SMS_MAX) {
  let s = svc;
  while (build(s).length > maxLen && s.length > 8) s = s.slice(0, -2).trim();
  const out = build(s === svc ? s : `${s}…`);
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}
export const smsConfirmText = (a: Appointment) =>
  fitSms((s) => `Fatema Beauty: تم استلام حجزكِ وتأكيد موعدكِ لـ${s} يوم ${shortWhen(a.starts_at)}. نرجو الحضور قبل 10 دقائق.`, a.service?.name ?? "الجلسة");
export const smsReminderText = (a: Appointment, hasPriorNoShow = false) =>
  hasPriorNoShow
    ? fitSms((s) => `Fatema Beauty: تذكير بموعدكِ لـ${s} يوم ${shortWhen(a.starts_at)}. نرجو تأكيد الحضور؛ تكرار عدم الحضور دون اعتذار قد يحرمكِ من الحجز مستقبلاً.`, a.service?.name ?? "الجلسة", 201)
    : fitSms((s) => `Fatema Beauty: تذكير بموعدكِ لـ${s} يوم ${shortWhen(a.starts_at)}. نرجو تأكيد الحضور أو إخبارنا بالإلغاء بالرد.`, a.service?.name ?? "الجلسة");
export const smsApologyText = (a: Appointment) =>
  fitSms((s) => `Fatema Beauty: نعتذر، تعذّر تثبيت موعد ${s} يوم ${shortWhen(a.starts_at)}. تواصلي معنا لموعد آخر.`, a.service?.name ?? "الجلسة");

/** Sends an SMS through the «staff-sms» Edge Function (phone is taken from the appointment on the server). */
export async function sendSms(id: string, kind: ConfirmKind, text: string, dryRun = false) {
  const { data, error } = await supabase.functions.invoke("staff-sms", { body: { appointment_id: id, kind, text, dry_run: dryRun } });
  if (error) {
    let msg = "تعذّر إرسال الرسالة.";
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; if (j?.error) msg = j.error; } catch { /* keep message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  revalidate("appointments"); revalidate("booking-requests");
  return data as { ok: true; dry_run: boolean };
}

/** «إرسال عبر التطبيق»: notification + staff message in her chat. hasApp=false → she has not signed in to the app yet. */
export async function sendInApp(id: string, kind: ConfirmKind, body: string) {
  const { data, error } = await supabase.rpc("send_app_confirmation", { p_appt: id, p_kind: kind, p_body: body });
  if (error) throw new Error(/not allowed/.test(error.message) ? "لا تملكين صلاحية الإرسال." : /no patient/.test(error.message) ? "لا يوجد ملف مراجِعة مرتبط بهذا الموعد." : "تعذّر الإرسال عبر التطبيق.");
  revalidate("appointments"); revalidate("booking-requests");
  return { hasApp: !!(data as { has_app?: boolean } | null)?.has_app };
}

export async function markWhatsApp(id: string, kind: ConfirmKind) {
  const { error } = await supabase.rpc("mark_confirm_channel", { p_id: id, p_channel: "whatsapp", p_kind: kind });
  if (error) console.warn("[mark_confirm_channel]", error);
  revalidate("appointments"); revalidate("booking-requests");
}
