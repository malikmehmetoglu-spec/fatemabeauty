"use client";

import { useState } from "react";
import { AdminShell } from "@/components/shell";
import { EmptyState, ErrorNote, Icon, Loading, Modal, NumberInput, Select, SubmitButton, Tag, TextArea, TextInput } from "@/components/ui";
import { useQuery } from "@/lib/db/query";
import { deleteDebt, financeError, listDebts, saveDebt, useLiveFinance, type DebtPayment, type DebtRow } from "@/lib/db/finance";
import { currentRate, usd, type Currency } from "@/lib/db/fx";
import { arDate, dayKey, money } from "@/lib/format";
import { C, SHB } from "@/lib/tokens";
import { Amount, Big, DeepBtn, LATIN, LightBtn, PANEL, PanelTitle, Pill, StatCard, downloadCsv } from "../parts";
import { ExpenseDialog } from "../expenses/ExpenseDialog";
import css from "../finance.module.css";

type Filter = "all" | "open" | "overdue" | "paid";
const FILTERS: [Filter, string][] = [
  ["all", "الكل"],
  ["open", "قائمة"],
  ["overdue", "متأخرة"],
  ["paid", "مسدّدة بالكامل"],
];

const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${a}T12:00:00Z`).getTime() - new Date(`${b}T12:00:00Z`).getTime()) / 864e5);

const isOverdue = (d: DebtRow, today: string) => d.remaining > 0 && !!d.due_on && daysBetween(today, d.due_on) > 0;

export default function DebtsPage() {
  useLiveFinance("finance-debts");
  const today = dayKey();
  const { data, loading, error } = useQuery(["debts", "all"], listDebts);
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<DebtRow | "new" | null>(null);
  const [payingDebt, setPayingDebt] = useState<DebtRow | null>(null);
  const [historyDebtId, setHistoryDebtId] = useState<string | null>(null);
  const [editingPayment, setEditingPayment] = useState<(DebtPayment & { debt_id: string }) | null>(null);

  const all = data ?? [];
  const historyDebt = historyDebtId ? (all.find((d) => d.id === historyDebtId) ?? null) : null;
  const openList = all.filter((d) => d.remaining > 0);
  const overdueList = all.filter((d) => isOverdue(d, today));
  const paidList = all.filter((d) => d.remaining === 0);

  const totalRemaining = openList.reduce((s, d) => s + d.remaining, 0);
  const totalBorrowed = all.reduce((s, d) => s + d.total_amount, 0);
  const totalPaid = all.reduce((s, d) => s + d.paid_amount, 0);
  const overdueRemaining = overdueList.reduce((s, d) => s + d.remaining, 0);

  const shown =
    filter === "open"
      ? openList
      : filter === "overdue"
        ? overdueList
        : filter === "paid"
          ? paidList
          : all;

  return (
    <AdminShell
      active="المالية"
      title="ديون الموردين"
      subtitle={openList.length ? `${openList.length} دين قائم · متبقي ${money(totalRemaining)}` : "سجل الديون والالتزامات المرتبطة بالمصاريف"}
      actions={
        <>
          <LightBtn
            icon="download"
            disabled={!all.length}
            style={{ height: 46, borderRadius: 23 }}
            onClick={() =>
              downloadCsv(
                `debts-${today}.csv`,
                ["اسم الدين", "الجهة", "الإجمالي", "المسدّد", "المتبقي", "تاريخ السحب", "موعد التسديد", "ملاحظة"],
                all.map((d) => [d.title, d.creditor, d.total_amount, d.paid_amount, d.remaining, d.borrowed_on, d.due_on ?? "", d.note ?? ""])
              )
            }
          >
            تصدير
          </LightBtn>
          <DeepBtn icon="plus" onClick={() => setEditing("new")}>دين جديد</DeepBtn>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className={css.stats}>
          <StatCard
            dark
            label="إجمالي الديون المتبقية"
            value={<Big n={totalRemaining} />}
            sub={`${openList.length} دين غير مسدّد بالكامل`}
            icon="wallet"
          />
          <StatCard
            label="إجمالي الديون المسجّلة"
            value={<Big n={totalBorrowed} />}
            sub={`المسدّد حتى الآن ${money(totalPaid)}`}
            icon="receipt"
          />
          <StatCard
            label="ديون متأخرة"
            value={<Big n={overdueRemaining} />}
            sub={overdueList.length ? `${overdueList.length} دين تجاوز موعد التسديد` : "لا ديون متأخرة"}
            icon="alert"
          />
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {FILTERS.map(([k, label]) => {
            const count =
              k === "all"
                ? all.length
                : k === "open"
                  ? openList.length
                  : k === "overdue"
                    ? overdueList.length
                    : paidList.length;
            return (
              <Pill key={k} on={filter === k} onClick={() => setFilter(k)}>
                {label} ({count})
              </Pill>
            );
          })}
        </div>

        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorNote>تعذّر التحميل: {error}</ErrorNote>
        ) : all.length === 0 ? (
          <EmptyState
            icon="wallet"
            title="لا ديون مسجّلة بعد"
            text="أضيفي أي دين أو سحب كمية أدوية وحددي الجهة وتاريخ السحب وموعد التسديد، ثم اربطي دفعات التسديد من نموذج المصروفات ليُخصم تلقائياً."
            action={<DeepBtn icon="plus" onClick={() => setEditing("new")}>إضافة دين جديد</DeepBtn>}
          />
        ) : shown.length === 0 ? (
          <EmptyState compact icon="search" title="لا ديون في هذا التصنيف" />
        ) : (
          <div style={{ ...PANEL, padding: "8px 20px" }}>
            <PanelTitle right="كل دفعة تُسجَّل كمصروف مربوط بالدين وتُخصم تلقائياً">قائمة الديون</PanelTitle>
            <div className={css.thead}>
              {[
                ["الدين والجهة", 2.1],
                ["التسديد", 1.5],
                ["المتبقي", 1.1],
                ["تاريخ السحب", 1.1],
                ["موعد التسديد", 1.2],
                ["الحالة", 1.1],
                ["إجراءات", 1.7],
              ].map(([h, w]) => (
                <div key={h as string} style={{ flex: w as number }}>
                  {h}
                </div>
              ))}
            </div>
            {shown.map((d) => {
              const pct = d.total_amount > 0 ? Math.min(100, Math.round((d.paid_amount / d.total_amount) * 100)) : 0;
              const diff = d.due_on ? daysBetween(today, d.due_on) : null;
              return (
                <div key={d.id} className={css.tr} style={{ minHeight: 64 }}>
                  <div className={css.wide} style={{ flex: 2.1, minWidth: 0, lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 700, color: C.ink }}>{d.title}</div>
                    <div style={{ fontSize: 12, color: C.sub2 }}>
                      الجهة: <b style={{ color: C.accent }}>{d.creditor}</b>
                      {d.note ? ` · ${d.note}` : ""}
                    </div>
                  </div>
                  <div style={{ flex: 1.5, minWidth: 0 }}>
                    <span className={css.cellLabel}>التسديد</span>
                    <div style={{ ...LATIN, fontSize: 12.5, marginBottom: 4 }}>
                      {money(d.paid_amount, false)} من {money(d.total_amount, false)} ({pct}%)
                    </div>
                    <div style={{ height: 6, borderRadius: 3, background: "#EFE5F2", overflow: "hidden" }}>
                      <div style={{ width: `${pct}%`, height: "100%", borderRadius: 3, background: pct >= 100 ? C.okDeep : "linear-gradient(90deg,#C9A2D8,#7B4687)" }} />
                    </div>
                  </div>
                  <div style={{ flex: 1.1, minWidth: 0 }}>
                    <span className={css.cellLabel}>المتبقي</span>
                    <Amount n={d.remaining} color={d.remaining === 0 ? C.okDeep : C.accent} />
                  </div>
                  <div style={{ flex: 1.1, minWidth: 0, fontSize: 13, color: C.sub }}>
                    <span className={css.cellLabel}>تاريخ السحب</span>
                    {arDate(new Date(`${d.borrowed_on}T12:00:00`), { day: false })}
                  </div>
                  <div style={{ flex: 1.2, minWidth: 0, fontSize: 13 }}>
                    <span className={css.cellLabel}>موعد التسديد</span>
                    {d.due_on ? arDate(new Date(`${d.due_on}T12:00:00`), { day: false }) : <span style={{ color: C.muted }}>غير محدد</span>}
                  </div>
                  <div style={{ flex: 1.1, minWidth: 0 }}>
                    {d.remaining === 0 ? (
                      <Tag kind="green">مسدّد بالكامل</Tag>
                    ) : diff !== null && diff > 0 ? (
                      <Tag kind="pink">متأخر {diff} يوم</Tag>
                    ) : diff === 0 ? (
                      <Tag kind="amber">يستحق اليوم</Tag>
                    ) : diff !== null ? (
                      <Tag kind="lilac">بعد {-diff} يوم</Tag>
                    ) : (
                      <Tag kind="gray">قائم</Tag>
                    )}
                  </div>
                  <div style={{ flex: 1.7, minWidth: 0, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {d.remaining > 0 && (
                      <LightBtn icon="cash" onClick={() => setPayingDebt(d)} style={{ height: 34, padding: "0 12px", fontSize: 12.5 }}>
                        دفعة
                      </LightBtn>
                    )}
                    <button
                      type="button"
                      onClick={() => setHistoryDebtId(d.id)}
                      title="سجل الدفعات"
                      style={{ height: 34, padding: "0 11px", borderRadius: 17, border: "1px solid #EADCF0", background: C.white, color: C.sub, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" }}
                    >
                      الدفعات ({d.payments.length})
                    </button>
                    <button
                      type="button"
                      aria-label="تعديل"
                      onClick={() => setEditing(d)}
                      style={{ width: 34, height: 34, borderRadius: 17, border: "none", background: C.white, boxShadow: SHB, display: "flex", alignItems: "center", justifyContent: "center" }}
                    >
                      <Icon name="edit" color={C.accent} size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing && (
        <DebtDialog
          key={editing === "new" ? "new" : editing.id}
          debt={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}

      {payingDebt && (
        <ExpenseDialog
          key={`pay-${payingDebt.id}`}
          exp="new"
          defaultDebtId={payingDebt.id}
          defaultLabel={`دفعة دين: ${payingDebt.title}`}
          defaultCategory="مواد"
          onClose={() => setPayingDebt(null)}
        />
      )}

      {historyDebt && (
        <Modal open onClose={() => setHistoryDebtId(null)} title={`سجل دفعات: ${historyDebt.title}`} width={560}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, padding: "10px 14px", borderRadius: 16, background: "#FAF6FC", fontSize: 13 }}>
            <span>الجهة: <b>{historyDebt.creditor}</b></span>
            <span>الإجمالي: <b>{money(historyDebt.total_amount)}</b></span>
            <span>المسدّد: <b style={{ color: C.okDeep }}>{money(historyDebt.paid_amount)}</b></span>
            <span>المتبقي: <b style={{ color: C.accent }}>{money(historyDebt.remaining)}</b></span>
          </div>
          {historyDebt.payments.length === 0 ? (
            <div style={{ padding: "18px 0", textAlign: "center", fontSize: 13.5, color: C.sub2 }}>
              لم تُسجَّل أي دفعات لهذا الدين بعد. يمكنكِ تسجيل دفعة من زر «دفعة» أو من صفحة المصروفات واختيار هذا الدين.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {historyDebt.payments.map((p) => (
                <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderRadius: 16, background: C.white, border: "1px solid #EFE4F3" }}>
                  <div style={{ minWidth: 0, flex: 1, lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: C.ink }}>{p.label}</div>
                    <div style={{ fontSize: 12, color: C.sub2 }}>
                      {arDate(new Date(`${p.spent_on}T12:00:00`))} · {p.category}
                      {p.from_cash_box ? " · من الصندوق" : ""}
                      {p.note ? ` · ${p.note}` : ""}
                    </div>
                  </div>
                  <b className="latin" style={{ color: C.okDeep, whiteSpace: "nowrap" }}>{money(p.amount)}</b>
                  <button
                    type="button"
                    aria-label="تعديل أو حذف الدفعة"
                    title="تعديل أو حذف الدفعة"
                    onClick={() => setEditingPayment({ ...p, debt_id: historyDebt.id })}
                    style={{ width: 32, height: 32, borderRadius: 16, border: "none", background: C.white, boxShadow: SHB, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                  >
                    <Icon name="edit" color={C.accent} size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {editingPayment && (
        <ExpenseDialog
          key={`edit-pay-${editingPayment.id}`}
          exp={{ ...editingPayment, created_by: null, shift_id: null }}
          onClose={() => setEditingPayment(null)}
        />
      )}
    </AdminShell>
  );
}

function DebtDialog({ debt, onClose }: { debt: DebtRow | null; onClose: () => void }) {
  const [title, setTitle] = useState(debt?.title ?? "");
  const [creditor, setCreditor] = useState(debt?.creditor ?? "");
  const [currency, setCurrency] = useState<Currency>("SYP");
  const [amount, setAmount] = useState(debt ? String(debt.total_amount) : "");
  const fx = useQuery(["fx", "current"], currentRate);
  const rate = fx.data?.usd_to_syp ?? 0;
  const [borrowedOn, setBorrowedOn] = useState(debt?.borrowed_on ?? dayKey());
  const [dueOn, setDueOn] = useState(debt?.due_on ?? "");
  const [note, setNote] = useState(debt?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!title.trim() || !creditor.trim() || !(Number(amount) > 0)) {
      setErr("أدخلي اسم الدين والجهة والمبلغ.");
      return;
    }
    if (currency === "USD" && !(rate > 0)) {
      setErr("لم يُضبط سعر صرف الدولار بعد.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(borrowedOn)) {
      setErr("اختاري تاريخ سحب الدين.");
      return;
    }
    setBusy(true);
    setErr(null);
    const num = Number(amount);
    const sypAmount = currency === "USD" ? Math.round(num * rate) : Math.round(num);
    const fxTag = currency === "USD" ? `${usd(num)} × ${rate.toLocaleString("en-US")}` : "";
    const finalNote = fxTag ? (note.trim() ? `${note.trim()} (${fxTag})` : fxTag) : (note.trim() || null);

    try {
      await saveDebt({
        id: debt?.id,
        title: title.trim(),
        creditor: creditor.trim(),
        total_amount: sypAmount,
        borrowed_on: borrowedOn,
        due_on: dueOn || null,
        note: finalNote,
      });
      onClose();
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  };

  const del = async () => {
    if (!debt) return;
    setBusy(true);
    try {
      await deleteDebt(debt.id);
      onClose();
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={debt ? "تعديل بيانات الدين" : "إضافة دين جديد"}
      footer={
        <>
          <SubmitButton onClick={save} busy={busy}>حفظ</SubmitButton>
          {debt && (
            <button
              type="button"
              onClick={() => (confirmDel ? del() : setConfirmDel(true))}
              style={{ height: 50, padding: "0 20px", borderRadius: 25, border: "1px solid #F3D3E0", background: C.white, color: C.danger, fontWeight: 600 }}
            >
              {confirmDel ? "تأكيد الحذف" : "حذف"}
            </button>
          )}
        </>
      }
    >
      <TextInput label="اسم الدين" required value={title} onChange={setTitle} placeholder="مثلاً: سحب كمية أدوية مستودع الميماس" />
      <TextInput label="لمن (الجهة / المستودع)" required value={creditor} onChange={setCreditor} placeholder="مثلاً: مستودع الميماس للأدوية" />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Select
          label="العملة"
          value={currency}
          onChange={(v) => setCurrency(v as Currency)}
          options={[{ value: "SYP", label: "ل.س" }, { value: "USD", label: "دولار ($)" }]}
          style={{ flex: "0 0 115px" }}
        />
        <NumberInput
          label="المبلغ الإجمالي للدين"
          required
          value={amount}
          onChange={setAmount}
          suffix={currency === "USD" ? "$" : "ل.س"}
          style={{ flex: "1 1 180px" }}
        />
      </div>
      {currency === "USD" && (
        <div style={{ fontSize: 13, color: C.sub2, background: "#FAF6FC", padding: "8px 12px", borderRadius: 12 }}>
          {rate > 0 ? (
            <>سعر الصرف: <b className="latin">1$ = {rate.toLocaleString("en-US")}</b> ل.س{Number(amount) > 0 ? <> · المعادل بالليرة: <b style={{ color: C.accent }}>{money(Math.round(Number(amount) * rate))}</b></> : null}</>
          ) : (
            <span style={{ color: C.danger }}>لم يُضبط سعر صرف الدولار بعد.</span>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <TextInput label="تاريخ سحب الدين" type="date" dir="ltr" required value={borrowedOn} onChange={setBorrowedOn} style={{ flex: "1 1 160px" }} />
        <TextInput label="موعد التسديد المتفق عليه" type="date" dir="ltr" value={dueOn} onChange={setDueOn} style={{ flex: "1 1 160px" }} />
      </div>
      <TextArea label="ملاحظة" value={note} onChange={setNote} rows={2} placeholder="تفاصيل الأدوية أو شروط التسديد..." />
      {err && <ErrorNote>{err}</ErrorNote>}
    </Modal>
  );
}
