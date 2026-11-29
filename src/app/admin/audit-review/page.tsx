"use client";

import { useMemo, useState } from "react";
import { AdminShell } from "@/components/shell";
import { DataTable, EmptyState, ErrorNote, GhostButton, Kpi, Loading, Modal, SubmitButton, Tag, TextInput } from "@/components/ui";
import { useQuery } from "@/lib/db/query";
import { listRange, dateOfKey } from "@/lib/db/appointments";
import { listSpecialists } from "@/lib/db/catalog";
import { customerName, financeError, invoiceTitle, listInvoices, PAY_LABEL, voidInvoice, type InvoiceRow } from "@/lib/db/finance";
import { permsOf } from "@/lib/permissions";
import { useSession } from "@/lib/supabase/session";
import { arDate, clock, dayKey, dayRange, money } from "@/lib/format";
import { C } from "@/lib/tokens";

export default function AuditReviewPage() {
  const { staff } = useSession();
  const isAdmin = staff?.role === "owner" || staff?.role === "admin";
  const perms = staff ? permsOf({ role: staff.role, permissions: staff.permissions }) : new Set();

  const canSeeServices = isAdmin || staff?.role === "reception" || perms.has("calendar");
  const canSeeProducts = isAdmin || staff?.role === "accountant" || perms.has("cashier") || perms.has("pos") || perms.has("finance");

  const realToday = dayKey();
  const [day, setDay] = useState(realToday);
  const activeDay = isAdmin ? day : realToday;
  const r = dayRange(activeDay);

  const appts = useQuery(["audit", "appts", activeDay], () => listRange(activeDay, activeDay));
  const team = useQuery(["catalog", "specialists-all"], () => listSpecialists());
  const invs = useQuery(["audit", "invoices", activeDay], () => listInvoices(r.from, r.to));

  const [voidTarget, setVoidTarget] = useState<InvoiceRow | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const shift = (n: number) => setDay(dayKey(new Date(dateOfKey(day).getTime() + n * 864e5)));

  const specialistSummary = useMemo(() => {
    const list = (appts.data ?? []).filter((a) => a.status !== "cancelled");
    return (team.data ?? []).map((sp) => {
      const mine = list.filter((a) => a.specialist_id === sp.id);
      const done = mine.filter((a) => a.status === "done").length;
      const noShow = mine.filter((a) => a.status === "no_show").length;
      const remaining = mine.filter((a) => ["pending", "confirmed", "checked_in", "in_session"].includes(a.status)).length;
      const revenue = mine.filter((a) => a.status === "done").reduce((s, a) => s + (a.price ?? 0), 0);
      return { sp, total: mine.length, done, remaining, noShow, revenue };
    }).filter((x) => x.total > 0);
  }, [appts.data, team.data]);

  const { serviceInvs, productInvs } = useMemo(() => {
    const all = invs.data ?? [];
    const srv: InvoiceRow[] = [];
    const prod: InvoiceRow[] = [];
    for (const inv of all) {
      const items = inv.invoice_items ?? [];
      const hasProduct = items.some((it) => it.kind === "product");
      const hasService = !!inv.appointment_id || items.some((it) => it.kind === "service" || it.kind === "package");
      if (hasProduct && !hasService) prod.push(inv);
      else if (hasService) srv.push(inv);
      else prod.push(inv);
    }
    return { serviceInvs: srv, productInvs: prod };
  }, [invs.data]);

  const activeServiceTotal = serviceInvs.filter((i) => !i.void).reduce((s, i) => s + i.total, 0);
  const activeProductTotal = productInvs.filter((i) => !i.void).reduce((s, i) => s + i.total, 0);

  async function handleVoid() {
    if (!voidTarget) return;
    if (!voidReason.trim()) { setErr("اكتبي سبب التراجع / الإلغاء."); return; }
    setBusy(true);
    setErr("");
    try {
      await voidInvoice(voidTarget.id, voidReason.trim());
      setVoidTarget(null);
      setVoidReason("");
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  const renderInvoiceTable = (rows: InvoiceRow[], emptyTitle: string) => {
    if (rows.length === 0) return <EmptyState icon="receipt" title={emptyTitle} text="لا توجد فواتير في هذا اليوم." />;
    return (
      <DataTable
        headers={["رقم الفاتورة", "العميلة", "التفاصيل", "الوقت", "الطريقة", "المبلغ", "الحالة", ""]}
        widths={[0.8, 1.3, 1.8, 0.7, 0.8, 1, 0.9, 1]}
        rows={rows.map((i) => [
          <span key="no" className="latin">#{i.no}</span>,
          <b key="c">{customerName(i)}</b>,
          invoiceTitle(i),
          <span key="t" className="latin">{clock(i.created_at)}</span>,
          PAY_LABEL[i.method] ?? i.method,
          <b key="m" style={{ color: i.void ? C.sub2 : C.accent, textDecoration: i.void ? "line-through" : "none" }}>{money(i.total)}</b>,
          i.void ? <Tag key="s" kind="gray">ملغاة</Tag> : i.paid ? <Tag key="s" kind="green">مدفوعة</Tag> : <Tag key="s" kind="amber">غير مدفوعة</Tag>,
          !i.void ? (
            <GhostButton key="v" color={C.danger} onClick={() => { setVoidTarget(i); setVoidReason(""); setErr(""); }}>
              تراجع / إلغاء
            </GhostButton>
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
        {canSeeServices && (
          <Kpi dark label="فواتير الخدمات والجلسات" value={money(activeServiceTotal)} sub={`${serviceInvs.filter((i) => !i.void).length} فاتورة`} icon="receipt" />
        )}
        {canSeeProducts && (
          <Kpi label="فواتير مبيعات المستحضرات" value={money(activeProductTotal)} sub={`${productInvs.filter((i) => !i.void).length} فاتورة`} icon="bag" />
        )}
        {canSeeServices && (
          <Kpi label="الأخصائيات النشطات" value={specialistSummary.length} sub="ملخص المواعيد اليومي" icon="users" />
        )}
      </div>

      {appts.loading || invs.loading ? (
        <Loading />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {canSeeServices && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>ملخص الأخصائيات اليومي</h2>
              {specialistSummary.length === 0 ? (
                <EmptyState icon="users" title="لا مواعيد للأخصائيات" text="لم تُسجّل مواعيد للأخصائيات في هذا اليوم." />
              ) : (
                <DataTable
                  headers={["الأخصائية", "إجمالي المواعيد", "المنتهية", "المتبقية", "لم تحضر", "قيمة المنجز"]}
                  widths={[1.6, 1, 1, 1, 1, 1.2]}
                  rows={specialistSummary.map((x) => [
                    <b key="n">{x.sp.name}</b>,
                    <span key="t" className="latin">{x.total}</span>,
                    <Tag key="d" kind="green">{x.done}</Tag>,
                    <Tag key="r" kind="amber">{x.remaining}</Tag>,
                    <span key="ns" className="latin">{x.noShow}</span>,
                    <b key="rev" style={{ color: C.accent }}>{money(x.revenue)}</b>,
                  ])}
                />
              )}
            </section>
          )}

          {canSeeServices && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>فواتير الخدمات والجلسات</h2>
              {renderInvoiceTable(serviceInvs, "لا فواتير خدمات")}
            </section>
          )}

          {canSeeProducts && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>فواتير مبيعات المستحضرات</h2>
              {renderInvoiceTable(productInvs, "لا فواتير مستحضرات")}
            </section>
          )}
        </div>
      )}

      {voidTarget && (
        <Modal
          open
          onClose={() => setVoidTarget(null)}
          title={`تراجع / إلغاء الفاتورة #${voidTarget.no}`}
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
    </AdminShell>
  );
}