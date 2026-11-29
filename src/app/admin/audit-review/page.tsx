"use client";

import { useMemo, useState } from "react";
import { AdminShell } from "@/components/shell";
import { DataTable, EmptyState, ErrorNote, GhostButton, Kpi, Loading, Modal, Select, SubmitButton, Tag, TextInput } from "@/components/ui";
import { invalidate, useQuery } from "@/lib/db/query";
import { listRange, dateOfKey } from "@/lib/db/appointments";
import { listServices, listSpecialists, priceLabel } from "@/lib/db/catalog";
import { levelsOf, listLevels } from "@/lib/db/levels";
import { createInvoice, customerName, financeError, invoiceTitle, listInvoices, listSellables, PAY_LABEL, voidInvoice, type InvoiceRow } from "@/lib/db/finance";
import { permsOf } from "@/lib/permissions";
import { useSession } from "@/lib/supabase/session";
import { supabase } from "@/lib/supabase/client";
import { arDate, atDamascus, clock, dayKey, dayRange, money } from "@/lib/format";
import { C, SH } from "@/lib/tokens";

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

  const maxRev = Math.max(1, ...specialistSummary.map((x) => x.revenue));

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

  const editLvls = useMemo(() => levelsOf(levels.data, editSvcKey), [levels.data, editSvcKey]);

  function openServiceEdit(inv: InvoiceRow) {
    const appt = (appts.data ?? []).find((a) => a.id === inv.appointment_id);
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
      await voidInvoice(voidTarget.id, voidReason.trim());
      invalidate("audit");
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
    const svc = (services.data ?? []).find((s) => s.key === editSvcKey);
    if (!svc) { setErr("اختاري الخدمة."); return; }
    setBusy(true);
    setErr("");
    try {
      const appt = (appts.data ?? []).find((a) => a.id === editSvcTarget.appointment_id);
      if (appt) {
        const { error } = await supabase.rpc("edit_appointment" as never, {
          p_id: appt.id,
          p_starts: atDamascus(dayKey(new Date(appt.starts_at)), clock(appt.starts_at)),
          p_service: editSvcKey,
          p_level: editLvId || editLvls[0]?.id || null,
          p_specialist: editSpId || null,
          p_note: appt.note ?? "",
          p_walk_in_name: appt.walk_in_name ?? "",
          p_walk_in_phone: appt.walk_in_phone ?? "",
        } as never);
        if (error) throw error;
      }
      await voidInvoice(editSvcTarget.id, "تعديل الجلسة من المراجعة والتدقيق");
      const lv = editLvls.find((l) => l.id === editLvId) ?? editLvls[0];
      const unitPrice = lv ? Number(lv.price ?? svc.price) : Number(svc.price);
      await createInvoice({
        patientId: editSvcTarget.patient_id,
        appointmentId: editSvcTarget.appointment_id,
        walkInName: editSvcTarget.walk_in_name,
        lines: [{ kind: "service", ref: svc.key, qty: 1, label: svc.name, unit_price: unitPrice }],
        discount: editSvcTarget.discount ?? 0,
        payments: [{ method: editSvcTarget.method, amount: Math.max(0, unitPrice - (editSvcTarget.discount ?? 0)) }],
        note: "تعديل فاتورة",
      });
      invalidate("audit");
      setEditSvcTarget(null);
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProductEdit() {
    if (!editProdTarget) return;
    setBusy(true);
    setErr("");
    try {
      if (prodAction === "return") {
        await voidInvoice(editProdTarget.id, "إرجاع مستحضر من المراجعة والتدقيق");
      } else {
        const prod = (sellables.data?.products ?? []).find((p) => p.key === newProdKey);
        if (!prod) { setErr("اختاري المستحضر البديل."); setBusy(false); return; }
        await voidInvoice(editProdTarget.id, `استبدال بمستحضر: ${prod.name_ar || prod.name}`);
        const price = Number(prod.price ?? 0);
        await createInvoice({
          patientId: editProdTarget.patient_id,
          walkInName: editProdTarget.walk_in_name,
          lines: [{ kind: "product", ref: prod.key, qty: 1, label: prod.name_ar || prod.name, unit_price: price }],
          discount: 0,
          payments: [{ method: editProdTarget.method, amount: price }],
          note: "استبدال مستحضر",
        });
      }
      invalidate("audit");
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
        widths={[0.7, 1.2, 1.6, 0.6, 0.7, 0.9, 0.8, 1.5]}
        rows={rows.map((i) => [
          <span key="no" className="latin">#{i.no}</span>,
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
          <Kpi label="الأخصائيات النشطات" value={specialistSummary.length} sub="ملخص المواعيد اليومي" icon="users" />
        )}
      </div>

      {appts.loading || invs.loading ? (
        <Loading />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {canSeeServices && (
            <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>ملخص الأخصائيات اليومي</h2>
              {specialistSummary.length === 0 ? (
                <EmptyState icon="users" title="لا مواعيد للأخصائيات" text="لم تُسجّل مواعيد للأخصائيات في هذا اليوم." />
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
                  {specialistSummary.map((x) => {
                    const pctDone = x.total ? Math.round((x.done / x.total) * 100) : 0;
                    const pctRev = Math.round((x.revenue / maxRev) * 100);
                    return (
                      <div key={x.sp.id} style={{ borderRadius: 22, padding: "16px 18px", background: C.white, border: "1px solid #F0E6F3", boxShadow: SH, display: "flex", flexDirection: "column", gap: 10 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <b style={{ fontSize: 15.5, color: C.ink }}>{x.sp.name}</b>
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
                          <div style={{ height: 7, borderRadius: 4, background: "#ECE2EF", overflow: "hidden" }}>
                            <div style={{ width: `${pctDone}%`, height: "100%", borderRadius: 4, background: "linear-gradient(90deg, #C9A2D8, #7B4687)" }} />
                          </div>
                          <div style={{ height: 5, borderRadius: 3, background: "#F5EFF7", overflow: "hidden" }}>
                            <div style={{ width: `${pctRev}%`, height: "100%", borderRadius: 3, background: "#C8507F" }} />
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
              {renderInvoiceTable(serviceInvs, "لا فواتير خدمات", true)}
            </section>
          )}

          {canSeeProducts && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h2 style={{ fontSize: 16, fontWeight: 700, color: C.ink, margin: 0 }}>فواتير مبيعات المستحضرات</h2>
              {renderInvoiceTable(productInvs, "لا فواتير مستحضرات", false)}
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

      {editSvcTarget && (
        <Modal
          open
          onClose={() => setEditSvcTarget(null)}
          title={`تعديل فاتورة الجلسة #${editSvcTarget.no} — ${customerName(editSvcTarget)}`}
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
            options={[{ value: "", label: "غير محدّدة" }, ...(team.data ?? []).map((t) => ({ value: t.id, label: t.name }))]}
          />
          {err && <ErrorNote>{err}</ErrorNote>}
        </Modal>
      )}

      {editProdTarget && (
        <Modal
          open
          onClose={() => setEditProdTarget(null)}
          title={`تعديل فاتورة المستحضر #${editProdTarget.no} — ${customerName(editProdTarget)}`}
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