"use client";

import { useMemo, useState } from "react";
import { AdminShell } from "@/components/shell";
import { DataTable, EmptyState, ErrorNote, GhostButton, Kpi, Loading, Modal, Select, SubmitButton, Tag, TextInput } from "@/components/ui";
import { invalidate, useQuery } from "@/lib/db/query";
import { dateOfKey } from "@/lib/db/appointments";
import { listServices, priceLabel } from "@/lib/db/catalog";
import { levelsOf, listLevels } from "@/lib/db/levels";
import { customerName, financeError, invoiceTitle, listSellables, PAY_LABEL, type InvoiceRow } from "@/lib/db/finance";
import { permsOf } from "@/lib/permissions";
import { useSession } from "@/lib/supabase/session";
import { supabase } from "@/lib/supabase/client";
import { arDate, clock, dayKey, money } from "@/lib/format";
import { C, SH } from "@/lib/tokens";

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

type AuditPayload = {
  day: string;
  specialists: AuditSpec[];
  appointments: AuditAppt[];
  service_invoices: InvoiceRow[];
  product_invoices: InvoiceRow[];
};

const invalidateAll = () => {
  ["audit", "invoices", "finance", "appointments", "products", "patients", "commissions", "queue", "reception"].forEach(invalidate);
};

export default function AuditReviewPage() {
  const { staff } = useSession();
  const isAdmin = staff?.role === "owner" || staff?.role === "admin";
  const perms = staff ? permsOf({ role: staff.role, permissions: staff.permissions }) : new Set();

  const canSeeServices = isAdmin || staff?.role === "reception" || perms.has("calendar") || perms.has("reports");
  const canSeeProducts = isAdmin || staff?.role === "accountant" || perms.has("cashier") || perms.has("pos") || perms.has("finance") || perms.has("reports");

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

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const shift = (n: number) => setDay(dayKey(new Date(dateOfKey(day).getTime() + n * 864e5)));

  const specialists = auditQ.data?.specialists ?? [];
  const appointments = auditQ.data?.appointments ?? [];
  const serviceInvs = auditQ.data?.service_invoices ?? [];
  const productInvs = auditQ.data?.product_invoices ?? [];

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
        headers={["رقم الفاتورة", "العميلة", "التفاصيل", "الوقت", "الطريقة", "المبلغ", "الحالة", ""]}
        widths={[0.8, 1.2, 1.6, 0.6, 0.7, 0.9, 0.8, 1.5]}
        rows={rows.map((i) => [
          <span key="no" className="latin">{i.no}</span>,
          <b key="c">{customerName(i)}</b>,
          invoiceTitle(i),
          <span key="t" className="latin">{clock(i.created_at)}</span>,
          PAY_LABEL[i.method] ?? i.method,
          <b key="m" style={{ color: i.void ? C.sub2 : C.accent, textDecoration: i.void ? "line-through" : "none" }}>{money(i.total)}</b>,
          i.void ? <Tag key="s" kind="gray">ملغاة</Tag> : i.paid ? <Tag key="s" kind="green">مدفوعة</Tag> : <Tag key="s" kind="amber">غير مدفوعة</Tag>,
          !i.void ? (
            <div key="v" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <GhostButton color={C.accent} onClick={() => (isService ? openServiceEdit(i) : openProductEdit(i))}>
                تعديل
              </GhostButton>
              <GhostButton color={C.danger} onClick={() => { setVoidTarget(i); setVoidReason(""); setErr(""); }}>
                تراجع / إلغاء
              </GhostButton>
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
        {canSeeServices && (
          <Kpi dark label="فواتير الخدمات والجلسات" value={money(activeServiceTotal)} sub={`${serviceInvs.filter((i) => !i.void).length} فاتورة`} icon="receipt" />
        )}
        {canSeeProducts && (
          <Kpi label="فواتير مبيعات المستحضرات" value={money(activeProductTotal)} sub={`${productInvs.filter((i) => !i.void).length} فاتورة`} icon="bag" />
        )}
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
            <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>ملخص الأخصائيات والمواعيد اليومي</h2>
              {specCards.length === 0 && !unassignedCard ? (
                <EmptyState icon="users" title="لا مواعيد في هذا اليوم" text="لم تُسجّل مواعيد في هذا اليوم." />
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
                  {[...(unassignedCard ? [unassignedCard] : []), ...specCards].map((x) => {
                    const isUnassigned = x.id === "unassigned";
                    const pctDone = x.total ? Math.round((x.done / x.total) * 100) : 0;
                    const pctLoad = Math.round((x.total / maxTotal) * 100);
                    return (
                      <div key={x.id} style={{ borderRadius: 22, padding: "16px 18px", background: isUnassigned ? "#FFFBF3" : C.white, border: `1px solid ${isUnassigned ? "#F3E1BC" : "#F0E6F3"}`, boxShadow: SH, display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <b style={{ fontSize: 15.5, color: isUnassigned ? "#8A5A12" : C.ink }}>{x.name}</b>
                          <b style={{ fontSize: 14, color: C.accent }}>{money(x.revenue)}</b>
                        </div>
                        <div style={{ display: "flex", gap: 8, fontSize: 12.5, color: C.sub2, flexWrap: "wrap" }}>
                          <span>الكل: <b className="latin">{x.total}</b></span>
                          <span>·</span>
                          <span style={{ color: "#2F6E4A" }}>انتهت: <b className="latin">{x.done}</b></span>
                          <span>·</span>
                          <span style={{ color: "#8A5A12" }}>متبقية: <b className="latin">{x.remaining}</b></span>
                          {x.noShow > 0 && <><span>·</span><span style={{ color: C.danger }}>لم تحضر: <b className="latin">{x.noShow}</b></span></>}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                          <div title={`نسبة الإنجاز ${pctDone}%`} style={{ height: 7, borderRadius: 4, background: "#ECE2EF", overflow: "hidden" }}>
                            <div style={{ width: `${pctDone}%`, height: "100%", borderRadius: 4, background: "linear-gradient(90deg, #C9A2D8, #7B4687)" }} />
                          </div>
                          <div title="حجم المواعيد" style={{ height: 5, borderRadius: 3, background: "#F5EFF7", overflow: "hidden" }}>
                            <div style={{ width: `${pctLoad}%`, height: "100%", borderRadius: 3, background: isUnassigned ? "#E0A23A" : "#C8507F" }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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
    </AdminShell>
  );
}