"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AdminShell } from "@/components/shell";
import { DataTable, EmptyState, ErrorNote, GhostButton, Icon, Kpi, Loading, Modal, NumberInput, Select, SubmitButton, Tag, TextInput } from "@/components/ui";
import { invalidate, useQuery } from "@/lib/db/query";
import { dateOfKey } from "@/lib/db/appointments";
import { listServices, priceLabel } from "@/lib/db/catalog";
import { levelsOf, listLevels } from "@/lib/db/levels";
import { customerName, financeError, invoiceTitle, listSellables, PAY_LABEL, useLiveFinance, type InvoiceRow } from "@/lib/db/finance";
import { permsOf } from "@/lib/permissions";
import { useSession } from "@/lib/supabase/session";
import { supabase } from "@/lib/supabase/client";
import { arDate, clock, dayKey, money } from "@/lib/format";
import { initials } from "@/lib/data";
import { C, ICON_FILL, SH } from "@/lib/tokens";

type AuditAppt = {
  id: string;
  patient_id: string | null;
  service_key: string;
  level_id: string | null;
  specialist_id: string | null;
  status: string;
  starts_at: string;
  minutes: number;
  price: number;
  vip: boolean;
  note: string | null;
  walk_in_name: string | null;
  walk_in_phone: string | null;
};

type AuditSpec = {
  id: string;
  name: string;
  role: string;
  is_consultant: boolean;
};

type AuditExpense = {
  id: string;
  category: string;
  label: string;
  amount: number;
  spent_on: string;
  note: string | null;
  from_cash_box: boolean;
  created_at: string;
  staff_name: string | null;
};

type CashSummary = {
  service_cash: number;
  product_cash: number;
  debt_cash: number;
  expenses_total: number;
  expenses_till: number;
};

type AuditPayload = {
  day: string;
  specialists: AuditSpec[];
  appointments: AuditAppt[];
  service_invoices: InvoiceRow[];
  product_invoices: InvoiceRow[];
  expenses: AuditExpense[];
  cash_summary: CashSummary;
};

const invalidateAll = () => {
  ["audit", "invoices", "finance", "appointments", "products", "patients", "commissions", "queue", "reception"].forEach(invalidate);
};

export default function AuditReviewPage() {
  useLiveFinance("audit-finance");
  const { staff } = useSession();
  const isAdmin = staff?.role === "owner" || staff?.role === "admin";
  const perms = staff ? permsOf({ role: staff.role, permissions: staff.permissions }) : new Set();

  const canSeeServices = isAdmin || staff?.role === "reception" || perms.has("calendar") || perms.has("reports");
  const canSeeProducts = isAdmin || staff?.role === "accountant" || perms.has("cashier") || perms.has("pos") || perms.has("finance") || perms.has("reports");
  const canRecordExpenses = isAdmin || staff?.role === "reception" || perms.has("finance");

  const realToday = dayKey();
  const [day, setDay] = useState(realToday);
  const activeDay = isAdmin ? day : realToday;

  const auditQ = useQuery<AuditPayload>(
    ["audit", "data", activeDay],
    async () => {
      // @ts-expect-error RPC added via SQL migration
      const { data, error } = await supabase.rpc("audit_review_data", { p_day: activeDay });
      if (error) throw new Error(error.message);
      return data as unknown as AuditPayload;
    },
    { enabled: !!staff }
  );

  const services = useQuery(["catalog", "services"], listServices);
  const levels = useQuery(["levels", "all"], listLevels);
  const sellables = useQuery(["finance", "sellables"], listSellables);

  const [voidTarget, setVoidTarget] = useState<InvoiceRow | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [editSvcTarget, setEditSvcTarget] = useState<InvoiceRow | null>(null);
  const [editSvcKey, setEditSvcKey] = useState("");
  const [editLvId, setEditLvId] = useState("");
  const [editSpId, setEditSpId] = useState("");
  const [editProdTarget, setEditProdTarget] = useState<InvoiceRow | null>(null);
  const [prodAction, setProdAction] = useState<"replace" | "return">("replace");
  const [newProdKey, setNewProdKey] = useState("");
  const [discTarget, setDiscTarget] = useState<InvoiceRow | null>(null);
  const [discAmount, setDiscAmount] = useState("");
  const [discReason, setDiscReason] = useState("");

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const shift = (n: number) => setDay(dayKey(new Date(dateOfKey(day).getTime() + n * 864e5)));

  const specialists = auditQ.data?.specialists ?? [];
  const appointments = auditQ.data?.appointments ?? [];
  const serviceInvs = auditQ.data?.service_invoices ?? [];
  const productInvs = auditQ.data?.product_invoices ?? [];
  const expenses = auditQ.data?.expenses ?? [];
  const cashSummary = auditQ.data?.cash_summary ?? { service_cash: 0, product_cash: 0, debt_cash: 0, expenses_total: 0, expenses_till: 0 };

  const { specCards, unassignedCard } = useMemo(() => {
    const activeAppts = appointments.filter((a) => a.status !== "cancelled");
    const cards = specialists.map((sp) => {
      const mine = activeAppts.filter((a) => a.specialist_id === sp.id);
      const done = mine.filter((a) => a.status === "done").length;
      const noShow = mine.filter((a) => a.status === "no_show").length;
      const remaining = mine.filter((a) => ["pending", "confirmed", "checked_in", "in_session"].includes(a.status)).length;
      const revenue = mine.filter((a) => a.status === "done").reduce((s, a) => s + (a.price ?? 0), 0);
      return { id: sp.id, name: sp.name, total: mine.length, done, remaining, noShow, revenue };
    }).sort((a, b) => b.total - a.total);

    const unassigned = activeAppts.filter((a) => !a.specialist_id);
    const uCard = unassigned.length > 0 ? {
      id: "unassigned",
      name: "مواعيد بدون أخصائية محددة بعد",
      total: unassigned.length,
      done: unassigned.filter((a) => a.status === "done").length,
      remaining: unassigned.filter((a) => ["pending", "confirmed", "checked_in", "in_session"].includes(a.status)).length,
      noShow: unassigned.filter((a) => a.status === "no_show").length,
      revenue: unassigned.filter((a) => a.status === "done").reduce((s, a) => s + (a.price ?? 0), 0),
    } : null;

    return { specCards: cards, unassignedCard: uCard };
  }, [appointments, specialists]);

  const maxTotal = Math.max(1, ...specCards.map((x) => x.total), unassignedCard?.total ?? 0);
  const activeServiceTotal = serviceInvs.filter((i) => !i.void).reduce((s, i) => s + i.total, 0);
  const activeProductTotal = productInvs.filter((i) => !i.void).reduce((s, i) => s + i.total, 0);
  const visibleCashIn =
    (canSeeServices ? cashSummary.service_cash : 0) +
    (canSeeProducts ? cashSummary.product_cash : 0) +
    cashSummary.debt_cash;
  const expectedCashInDrawer = visibleCashIn - cashSummary.expenses_till;

  const editLvls = useMemo(() => levelsOf(levels.data, editSvcKey), [levels.data, editSvcKey]);

  function openServiceEdit(inv: InvoiceRow) {
    const appt = appointments.find((a) => a.id === inv.appointment_id);
    setEditSvcTarget(inv);
    setEditSvcKey(appt?.service_key ?? inv.invoice_items?.[0]?.ref ?? "");
    setEditLvId(appt?.level_id ?? "");
    setEditSpId(appt?.specialist_id ?? "");
    setErr("");
  }

  function openProductEdit(inv: InvoiceRow) {
    setEditProdTarget(inv);
    setProdAction("replace");
    setNewProdKey(sellables.data?.products?.[0]?.key ?? "");
    setErr("");
  }

  function openDiscount(inv: InvoiceRow) {
    setDiscTarget(inv);
    setDiscAmount(inv.discount > 0 ? String(inv.discount) : "");
    setDiscReason("");
    setErr("");
  }

  async function handleSaveDiscount() {
    if (!discTarget) return;
    const sub = discTarget.subtotal ?? discTarget.total;
    const amt = Math.round(Number(discAmount));
    if (discAmount.trim() === "" || Number.isNaN(amt) || amt < 0 || amt > sub) {
      setErr(`قيمة الخصم يجب أن تكون بين 0 و ${money(sub)}.`);
      return;
    }
    setBusy(true);
    setErr("");
    try {
      // @ts-expect-error RPC added via SQL migration
      const { error } = await supabase.rpc("audit_apply_invoice_discount", {
        p_invoice: discTarget.id,
        p_discount: amt,
        p_reason: discReason.trim() || null,
      });
      if (error) throw new Error(error.message);
      invalidateAll();
      setDiscTarget(null);
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleVoid() {
    if (!voidTarget) return;
    if (!voidReason.trim()) { setErr("اكتبي سبب التراجع / الإلغاء."); return; }
    setBusy(true);
    setErr("");
    try {
      // @ts-expect-error RPC added via SQL migration
      const { error } = await supabase.rpc("audit_void_today_invoice", {
        p_invoice: voidTarget.id,
        p_reason: voidReason.trim(),
      });
      if (error) throw new Error(error.message);
      invalidateAll();
      setVoidTarget(null);
      setVoidReason("");
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServiceEdit() {
    if (!editSvcTarget) return;
    if (!editSvcKey) { setErr("اختاري الخدمة."); return; }
    setBusy(true);
    setErr("");
    try {
      // @ts-expect-error RPC added via SQL migration
      const { error } = await supabase.rpc("audit_edit_service_invoice", {
        p_invoice: editSvcTarget.id,
        p_service: editSvcKey,
        p_level: editLvId || editLvls[0]?.id || null,
        p_specialist: editSpId || null,
      });
      if (error) throw new Error(error.message);
      invalidateAll();
      setEditSvcTarget(null);
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProductEdit() {
    if (!editProdTarget) return;
    if (prodAction === "replace" && !newProdKey) { setErr("اختاري المستحضر البديل."); return; }
    setBusy(true);
    setErr("");
    try {
      // @ts-expect-error RPC added via SQL migration
      const { error } = await supabase.rpc("audit_edit_product_invoice", {
        p_invoice: editProdTarget.id,
        p_action: prodAction,
        p_new_product: prodAction === "replace" ? newProdKey : null,
      });
      if (error) throw new Error(error.message);
      invalidateAll();
      setEditProdTarget(null);
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  const renderInvoiceTable = (rows: InvoiceRow[], emptyTitle: string, isService: boolean) => {
    if (rows.length === 0) return <EmptyState icon="receipt" title={emptyTitle} text="لا توجد فواتير في هذا اليوم." />;
    return (
      <DataTable
        minWidth={1100}
        rowHeight={58}
        headers={["رقم الفاتورة", "العميلة", "التفاصيل", "الوقت", "الطريقة", "المبلغ", "الحالة", ""]}
        widths={[0.8, 1.15, 1.35, 0.55, 0.65, 0.85, 0.7, 2.45]}
        rows={rows.map((i) => [
          <span key="no" className="latin">{i.no}</span>,
          <b key="c">{customerName(i)}</b>,
          invoiceTitle(i),
          <span key="t" className="latin">{clock(i.created_at)}</span>,
          PAY_LABEL[i.method] ?? i.method,
          <div key="m" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <b style={{ color: i.void ? C.sub2 : C.accent, textDecoration: i.void ? "line-through" : "none" }}>{money(i.total)}</b>
            {!i.void && i.discount > 0 && <span style={{ fontSize: 11, color: "#8A5A12" }}>خصم {money(i.discount)}</span>}
          </div>,
          i.void ? <Tag key="s" kind="gray">ملغاة</Tag> : i.paid ? <Tag key="s" kind="green">مدفوعة</Tag> : <Tag key="s" kind="amber">غير مدفوعة</Tag>,
          !i.void ? (
            <div key="v" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, flexWrap: "nowrap", width: "100%" }}>
              {i.method !== "package" && (
                <RowBtn icon="percent" label="خصم" color="#8A5A12" bg="#FFFDF8" border="#EAD8B4" onClick={() => openDiscount(i)} />
              )}
              <RowBtn icon="edit" label="تعديل" color={C.accent} bg={C.white} border="#EADCF0" onClick={() => (isService ? openServiceEdit(i) : openProductEdit(i))} />
              <RowBtn icon="refresh" label="تراجع / إلغاء" color={C.danger} bg="#FFF9FB" border="#F2D2DF" onClick={() => { setVoidTarget(i); setVoidReason(""); setErr(""); }} />
            </div>
          ) : (
            <span key="v" style={{ fontSize: 12, color: C.sub2 }}>{i.note || "—"}</span>
          ),
        ])}
      />
    );
  };

  return (
    <AdminShell
      active="المراجعة والتدقيق"
      title="المراجعة والتدقيق"
      subtitle={`${arDate(dateOfKey(activeDay), { year: true })}${isAdmin ? "" : " · عرض اليوم فقط"}`}
      actions={
        isAdmin ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <GhostButton icon="fwd" onClick={() => shift(-1)}>السابق</GhostButton>
            <GhostButton onClick={() => setDay(realToday)} style={{ opacity: activeDay === realToday ? 0.5 : 1 }}>اليوم</GhostButton>
            <GhostButton icon="back" onClick={() => shift(1)}>التالي</GhostButton>
            <input
              type="date"
              value={activeDay}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              dir="ltr"
              aria-label="اختيار يوم"
              style={{ height: 38, borderRadius: 12, border: "1px solid #EADCF0", padding: "0 10px", fontSize: 13 }}
            />
          </div>
        ) : undefined
      }
    >
      <div className="adm-row">
        <Kpi
          dark
          label="صافي الكاش المتوقع في الصندوق"
          value={money(expectedCashInDrawer)}
          sub={`نقدي ${money(visibleCashIn)} − من الصندوق ${money(cashSummary.expenses_till)}`}
          icon="cash"
        />
        {canSeeServices && (
          <Kpi
            label="فواتير الخدمات والجلسات"
            value={money(activeServiceTotal)}
            sub={`${serviceInvs.filter((i) => !i.void).length} فاتورة · نقدي ${money(cashSummary.service_cash)}`}
            icon="receipt"
          />
        )}
        {canSeeProducts && (
          <Kpi
            label="فواتير مبيعات المستحضرات"
            value={money(activeProductTotal)}
            sub={`${productInvs.filter((i) => !i.void).length} فاتورة · نقدي ${money(cashSummary.product_cash)}`}
            icon="bag"
          />
        )}
        <Kpi
          label="المصروفات والسحوبات"
          value={money(cashSummary.expenses_total)}
          sub={`${expenses.length} بنود · من الصندوق ${money(cashSummary.expenses_till)}`}
          icon="wallet"
        />
        {canSeeServices && (
          <Kpi label="إجمالي مواعيد اليوم" value={appointments.filter((a) => a.status !== "cancelled").length} sub={`${specCards.length} أخصائيات`} icon="users" />
        )}
      </div>

      {auditQ.error && <ErrorNote>{financeError(auditQ.error)}</ErrorNote>}

      {auditQ.loading ? (
        <Loading />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {canSeeServices && (
            <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16 }}>
              {/* Right/Main Card: Specialists Horizontal Progress Breakdown */}
              <div style={{ borderRadius: 26, padding: "18px 22px", background: C.white, border: "1px solid #F0E6F3", boxShadow: SH, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: C.ink }}>ملخص الأخصائيات اليومي</div>
                    <div style={{ fontSize: 12, color: C.sub2 }}>المنتهية والمتبقية لكل أخصائية</div>
                  </div>
                  <div style={{ display: "flex", gap: 10, fontSize: 11.5, color: C.sub2 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: "#2F8F83" }} />انتهت</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: "#C9A2D8" }} />متبقية</span>
                  </div>
                </div>

                {specCards.length === 0 && !unassignedCard ? (
                  <div style={{ fontSize: 13, color: C.sub2, padding: "16px 0" }}>لم تُسجّل مواعيد في هذا اليوم.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
                    {[...specCards, ...(unassignedCard ? [unassignedCard] : [])].map((x) => {
                      const isUnassigned = x.id === "unassigned";
                      const barScale = maxTotal > 0 ? (x.total / maxTotal) * 100 : 0;
                      const doneW = x.total ? (x.done / x.total) * 100 : 0;
                      const remW = x.total ? (x.remaining / x.total) * 100 : 0;
                      return (
                        <div key={x.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{ width: 30, height: 30, borderRadius: 15, flexShrink: 0, background: isUnassigned ? "#FCF1DE" : ICON_FILL, color: isUnassigned ? "#8A5A12" : C.accent, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 700 }}>
                            {isUnassigned ? "؟" : initials(x.name)}
                          </span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6, marginBottom: 4 }}>
                              <span style={{ fontSize: 13.5, fontWeight: 700, color: isUnassigned ? "#8A5A12" : C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {x.name}
                              </span>
                              <span style={{ fontSize: 12, color: C.sub2, flexShrink: 0 }}>
                                <b className="latin" style={{ color: "#2F8F83" }}>{x.done}</b>
                                <span> / </span>
                                <b className="latin" style={{ color: C.ink }}>{x.total}</b>
                                {x.revenue > 0 && <span style={{ color: C.accent, fontWeight: 700, marginInlineStart: 8 }}>{money(x.revenue)}</span>}
                              </span>
                            </div>
                            <div style={{ height: 7, borderRadius: 4, background: "#F3EDF6", overflow: "hidden" }}>
                              <div style={{ width: `${barScale}%`, height: "100%", display: "flex", borderRadius: 4, overflow: "hidden" }}>
                                {doneW > 0 && <div style={{ width: `${doneW}%`, background: "#2F8F83" }} />}
                                {remW > 0 && <div style={{ width: `${remW}%`, background: isUnassigned ? "#E0A23A" : "linear-gradient(90deg, #C9A2D8, #7B4687)" }} />}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Left Card: Day Status Overview */}
              {(() => {
                const activeAppts = appointments.filter((a) => a.status !== "cancelled");
                const tot = activeAppts.length;
                const stDone = activeAppts.filter((a) => a.status === "done").length;
                const stLive = activeAppts.filter((a) => a.status === "in_session" || a.status === "checked_in").length;
                const stWait = activeAppts.filter((a) => a.status === "confirmed" || a.status === "pending").length;
                const stNoShow = activeAppts.filter((a) => a.status === "no_show").length;
                const stUnassigned = activeAppts.filter((a) => !a.specialist_id).length;
                const rows = [
                  { label: "انتهت بنجاح", count: stDone, color: "#2F8F83" },
                  { label: "وصلت / في الجلسة الآن", count: stLive, color: "#C8507F" },
                  { label: "مواعيد قادمة", count: stWait, color: C.accent },
                  { label: "لم تحضر", count: stNoShow, color: "#B03D6A" },
                  { label: "بانتظار تعيين أخصائية", count: stUnassigned, color: "#E0A23A" },
                ];
                return (
                  <div style={{ borderRadius: 26, padding: "18px 22px", background: C.white, border: "1px solid #F0E6F3", boxShadow: SH, display: "flex", flexDirection: "column", gap: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <div style={{ fontSize: 16, fontWeight: 700, color: C.ink }}>حالة مواعيد اليوم</div>
                        <div style={{ fontSize: 12, color: C.sub2 }}>توزيع الحالات من إجمالي <span className="latin">{tot}</span> موعد</div>
                      </div>
                      <span className="latin" style={{ height: 30, padding: "0 12px", borderRadius: 15, background: "#F6EEF8", color: C.accent, fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center" }}>
                        {tot ? `${Math.round((stDone / tot) * 100)}% منجز` : "0%"}
                      </span>
                    </div>

                    <div style={{ height: 10, borderRadius: 5, background: "#F3EDF6", overflow: "hidden", display: "flex" }}>
                      {tot > 0 && rows.slice(0, 4).map((r) => r.count > 0 && (
                        <div key={r.label} style={{ width: `${(r.count / tot) * 100}%`, background: r.color }} />
                      ))}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 2 }}>
                      {rows.map((r) => (
                        <div key={r.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13.5, paddingBottom: 8, borderBottom: "1px solid #F6F0F8" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: C.ink, fontWeight: 600 }}>
                            <span style={{ width: 9, height: 9, borderRadius: 5, background: r.color }} />
                            {r.label}
                          </span>
                          <b className="latin" style={{ color: C.ink }}>{r.count}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </section>
          )}

          {canSeeServices && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>فواتير الخدمات والجلسات</h2>
              {renderInvoiceTable(serviceInvs, "لا فواتير خدمات في هذا اليوم", true)}
            </section>
          )}

          {canSeeProducts && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>فواتير مبيعات المستحضرات</h2>
              {renderInvoiceTable(productInvs, "لا فواتير مستحضرات في هذا اليوم", false)}
            </section>
          )}

          <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>
                مصروفات وسحوبات اليوم
                <span style={{ fontSize: 13, fontWeight: 600, color: C.sub2, marginInlineStart: 10 }}>
                  (الإجمالي: <span className="latin">{money(cashSummary.expenses_total)}</span> · من الصندوق:{" "}
                  <span className="latin">{money(cashSummary.expenses_till)}</span>)
                </span>
              </h2>
              {canRecordExpenses && activeDay === realToday && (
                <Link
                  href="/admin/audit-review/expenses"
                  style={{
                    height: 36,
                    padding: "0 14px",
                    borderRadius: 18,
                    border: "1px solid #EADCF0",
                    background: C.white,
                    color: C.accent,
                    fontSize: 13,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    textDecoration: "none",
                  }}
                >
                  <Icon name="plus" color={C.accent} size={14} stroke={2.2} />
                  تسجيل مصروف
                </Link>
              )}
            </div>
            {expenses.length === 0 ? (
              <EmptyState icon="wallet" title="لا مصروفات أو سحوبات مسجّلة في هذا اليوم" text="تظهر هنا تلقائياً كل السحوبات والمصروفات المسجّلة في هذا اليوم." />
            ) : (
              <DataTable
                minWidth={900}
                rowHeight={54}
                headers={["البند", "الفئة", "الوقت", "المصدر", "المبلغ", "سُجِّل بواسطة", "ملاحظة"]}
                widths={[1.6, 0.9, 0.65, 1, 0.9, 1, 1.3]}
                rows={expenses.map((ex) => [
                  <b key="l">{ex.label}</b>,
                  <Tag key="c" kind="lilac">{ex.category}</Tag>,
                  <span key="t" className="latin">{clock(ex.created_at)}</span>,
                  ex.from_cash_box ? <Tag key="src" kind="amber">من الصندوق</Tag> : <Tag key="src" kind="gray">خارج الصندوق</Tag>,
                  <b key="a" style={{ color: C.danger }}>− {money(ex.amount)}</b>,
                  <span key="by" style={{ fontSize: 13, color: C.sub }}>{ex.staff_name || "—"}</span>,
                  <span key="n" style={{ fontSize: 12.5, color: C.sub2 }}>{ex.note || "—"}</span>,
                ])}
              />
            )}
          </section>
        </div>
      )}

      {voidTarget && (
        <Modal
          open
          onClose={() => setVoidTarget(null)}
          title={`تراجع / إلغاء الفاتورة ${voidTarget.no}`}
          width={460}
          footer={
            <>
              <SubmitButton busy={busy} onClick={handleVoid}>تأكيد الإلغاء</SubmitButton>
              <GhostButton onClick={() => setVoidTarget(null)}>إغلاق</GhostButton>
            </>
          }
        >
          <div style={{ fontSize: 13.5, color: C.sub2, marginBottom: 8 }}>
            العميلة: <b>{customerName(voidTarget)}</b> · المبلغ: <b>{money(voidTarget.total)}</b>
          </div>
          <TextInput
            label="سبب التراجع / الإلغاء"
            required
            value={voidReason}
            onChange={setVoidReason}
            placeholder="مثلاً: تعديل نوع الجلسة أو خطأ في الإدخال"
          />
          {err && <ErrorNote>{err}</ErrorNote>}
        </Modal>
      )}

      {editSvcTarget && (
        <Modal
          open
          onClose={() => setEditSvcTarget(null)}
          title={`تعديل فاتورة الجلسة ${editSvcTarget.no} — ${customerName(editSvcTarget)}`}
          width={520}
          footer={
            <>
              <SubmitButton busy={busy} onClick={handleSaveServiceEdit}>حفظ وتحديث الفاتورة</SubmitButton>
              <GhostButton onClick={() => setEditSvcTarget(null)}>إغلاق</GhostButton>
            </>
          }
        >
          <Select
            label="الخدمة"
            value={editSvcKey}
            onChange={(v) => { setEditSvcKey(v); setEditLvId(""); }}
            options={(services.data ?? []).map((s) => ({ value: s.key, label: `${s.name} · ${priceLabel(s)}` }))}
          />
          {editLvls.length > 1 && (
            <Select
              label="المستوى"
              value={editLvId || editLvls[0].id}
              onChange={setEditLvId}
              options={editLvls.map((l) => ({ value: l.id, label: `${l.name} · ${money(Number(l.price ?? 0))}` }))}
            />
          )}
          <Select
            label="الأخصائية"
            value={editSpId}
            onChange={setEditSpId}
            options={[{ value: "", label: "غير محدّدة" }, ...specialists.map((t) => ({ value: t.id, label: t.name }))]}
          />
          {err && <ErrorNote>{err}</ErrorNote>}
        </Modal>
      )}

      {editProdTarget && (
        <Modal
          open
          onClose={() => setEditProdTarget(null)}
          title={`تعديل فاتورة المستحضر ${editProdTarget.no} — ${customerName(editProdTarget)}`}
          width={500}
          footer={
            <>
              <SubmitButton busy={busy} onClick={handleSaveProductEdit}>
                {prodAction === "return" ? "تأكيد الإرجاع" : "تأكيد الاستبدال"}
              </SubmitButton>
              <GhostButton onClick={() => setEditProdTarget(null)}>إغلاق</GhostButton>
            </>
          }
        >
          <Select
            label="الإجراء المطلوب"
            value={prodAction}
            onChange={(v) => setProdAction(v as "replace" | "return")}
            options={[
              { value: "replace", label: "استبدال المستحضر بمستحضر آخر" },
              { value: "return", label: "إرجاع المستحضر وإلغاء الفاتورة" },
            ]}
          />
          {prodAction === "replace" && (
            <Select
              label="المستحضر البديل"
              value={newProdKey}
              onChange={setNewProdKey}
              options={(sellables.data?.products ?? []).map((p) => ({
                value: p.key,
                label: `${p.name_ar || p.name} · ${money(Number(p.price ?? 0))}`,
              }))}
            />
          )}
          {err && <ErrorNote>{err}</ErrorNote>}
        </Modal>
      )}
      {discTarget && (
        <Modal
          open
          onClose={() => setDiscTarget(null)}
          title={`تطبيق خصم على الفاتورة ${discTarget.no} — ${customerName(discTarget)}`}
          width={480}
          footer={
            <>
              <SubmitButton busy={busy} onClick={handleSaveDiscount}>حفظ الخصم وتحديث المالية</SubmitButton>
              <GhostButton onClick={() => setDiscTarget(null)}>إغلاق</GhostButton>
            </>
          }
        >
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, color: C.sub2, padding: "8px 12px", borderRadius: 12, background: "#FAF6FC" }}>
            <span>المجموع الأصلي: <b>{money(discTarget.subtotal ?? discTarget.total)}</b></span>
            <span>الصافي بعد الخصم: <b style={{ color: C.accent }}>{money(Math.max(0, (discTarget.subtotal ?? discTarget.total) - Math.round(Number(discAmount) || 0)))}</b></span>
          </div>
          <NumberInput
            label="قيمة الخصم (ل.س)"
            required
            value={discAmount}
            onChange={setDiscAmount}
            suffix="ل.س"
          />
          <TextInput
            label="سبب الخصم (اختياري)"
            value={discReason}
            onChange={setDiscReason}
            placeholder="مثلاً: خصم خاص للعميلة أو تصحيح سعر"
          />
          {err && <ErrorNote>{err}</ErrorNote>}
        </Modal>
      )}
    </AdminShell>
  );
}

function RowBtn({
  icon,
  label,
  onClick,
  color = C.accent,
  bg = C.white,
  border = "#EADCF0",
}: {
  icon: string;
  label: string;
  onClick: () => void;
  color?: string;
  bg?: string;
  border?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        height: 32,
        padding: "0 11px",
        borderRadius: 16,
        border: `1px solid ${border}`,
        background: bg,
        fontSize: 12.5,
        fontWeight: 600,
        color,
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        whiteSpace: "nowrap",
        flexShrink: 0,
        boxShadow: "0 2px 6px rgba(123,70,135,0.05)",
      }}
    >
      <Icon name={icon} color={color} size={13.5} stroke={2} />
      {label}
    </button>
  );
}