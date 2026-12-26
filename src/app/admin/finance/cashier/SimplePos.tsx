"use client";

/**
 * «نقطة البيع» — the cashier's design, reduced for a pos-only seller: scan barcodes or search products,
 * one button that issues the invoice (paid in full) and opens the print dialog.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { AdminShell } from "@/components/shell";
import { EmptyState, ErrorNote, Icon, Loading } from "@/components/ui";
import { useQuery } from "@/lib/db/query";
import { createInvoice, financeError, getInvoice, listSellables, type CartLine, type InvoiceRow } from "@/lib/db/finance";
import { arDate, clock, money } from "@/lib/format";
import { useSession } from "@/lib/supabase/session";
import { C, ICON_FILL, SELECTED, SH, SHB } from "@/lib/tokens";
import { Amount, LATIN, OFF, PANEL } from "../parts";
import { useInvoicePrint } from "../InvoicePrint";
import { useLocations } from "../../inventory/dialogs";
import { qtyAt } from "@/lib/db/products";
import { ReturnDialog } from "./ReturnDialog";
import css from "../finance.module.css";

const GRAD = "linear-gradient(145deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0) 45%, rgba(0,0,0,0.20) 100%)";
const STEP: CSSProperties = { width: 26, height: 26, borderRadius: 13, flexShrink: 0, background: ICON_FILL, color: C.accent, fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" };

/** Normalize Arabic & Latin text for forgiving product/medicine name search. */
const normSearch = (v: string) =>
  v.trim().toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

function Title({ n, children }: { n: number; children: string }) {
  return <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 16, fontWeight: 700 }}><span style={{ ...STEP, ...LATIN }}>{n}</span>{children}</div>;
}
function QtyBtn({ icon, onClick, disabled, label }: { icon: string; onClick: () => void; disabled?: boolean; label: string }) {
  return <button type="button" aria-label={label} onClick={onClick} disabled={disabled} style={{ opacity: disabled ? 0.4 : 1, width: 32, height: 32, borderRadius: 16, border: "1px solid #EADCF0", background: C.white, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name={icon} color={C.accent} size={15} stroke={2.2} /></button>;
}

export default function SimplePos() {
  const { staff } = useSession();
  const sellables = useQuery(["finance", "sellables"], listSellables);
  const L = useLocations();
  const receipt = useInvoicePrint();
  const [code, setCode] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [payMode, setPayMode] = useState<"cash" | "card" | "gift" | "withdrawal">("cash");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retOpen, setRetOpen] = useState(false);
  const products = sellables.data?.products ?? [];
  const stockOf = (key?: string) => {
    const p = products.find((x) => x.key === key);
    if (!p) return 0;
    return L.multi && L.def ? qtyAt(L.map, p, L.def.id) : Number(p.stock);
  };
  useEffect(() => { if (done) { const t = setTimeout(() => setDone(null), 8000); return () => clearTimeout(t); } }, [done]);

  const q = normSearch(code);
  const hits = !q ? [] : products.filter((x) => {
    if (x.barcode && x.barcode.trim() === code.trim()) return true;
    return normSearch(x.name).includes(q) || normSearch(x.name_ar ?? "").includes(q);
  }).slice(0, 10);

  const addProduct = (p: (typeof products)[number]) => {
    const have = lines.find((l) => l.ref === p.key)?.qty ?? 0;
    if (have + 1 > stockOf(p.key)) { setErr(`لا توجد كمية كافية من «${p.name_ar || p.name}» في المخزون.`); return; }
    setErr(null); setDone(null); setCode("");
    setLines(have ? lines.map((l) => (l.ref === p.key ? { ...l, qty: l.qty + 1 } : l))
      : [...lines, { kind: "product", ref: p.key, qty: 1, label: p.name_ar ? `${p.name_ar} — ${p.name}` : p.name, unit_price: p.price ?? 0 }]);
  };

  const addCode = () => {
    const s = code.trim();
    if (!s) return;
    const exactBarcode = products.find((x) => x.barcode && x.barcode.trim() === s);
    const p = exactBarcode ?? (hits.length === 1 ? hits[0] : undefined);
    if (!p) {
      if (hits.length > 1) return; // keep dropdown open so cashier can pick from the list
      setErr("لم يُعثر على المنتج. تأكدي من الاسم أو أعيدي مسح الباركود.");
      return;
    }
    addProduct(p);
  };

  const total = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const isFree = payMode === "gift" || payMode === "withdrawal";
  const due = isFree ? 0 : total;
  const missing = !lines.length ? "أضيفي منتجاً واحداً على الأقل بالباركود أو البحث" : "";

  const sell = async () => {
    if (missing || busy) return;
    setBusy(true); setErr(null);
    try {
      const inv = await createInvoice({
        lines, discount: 0, payments: [{ method: payMode, amount: due }],
        note: isFree && note.trim() ? note.trim() : undefined,
        location: L.multi && L.def ? L.def.id : null,
      });
      if (inv) {
        const row = await getInvoice(inv.id).catch(() => ({ ...inv, patients: null, invoice_items: [], invoice_payments: [], appointments: null }) as InvoiceRow);
        receipt.print(row as InvoiceRow, { staff: staff?.name });
        setDone(inv.no ? String(inv.no) : "");
      }
      setLines([]); setPayMode("cash"); setNote("");
    } catch (e) { setErr(financeError(e)); } finally { setBusy(false); }
  };

  return (
    <AdminShell
      active="المالية"
      title="نقطة البيع"
      subtitle={`${arDate(new Date())} · ${clock()}`}
      actions={
        <button
          type="button"
          onClick={() => setRetOpen(true)}
          style={{ height: 46, borderRadius: 23, border: "1px solid #F4CEDE", background: "#FFF6FA", boxShadow: SHB, color: C.danger, fontSize: 13.5, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 7, padding: "0 16px", whiteSpace: "nowrap" }}
        >
          <Icon name="refresh" color={C.danger} size={17} stroke={1.9} />إرجاع أدوية
        </button>
      }
    >
      {sellables.loading && !sellables.data ? <Loading /> : (
        <div className={css.pos}>
          {/* ---------- products ---------- */}
          <div className={css.cBill} style={{ ...PANEL, display: "flex", flexDirection: "column", gap: 14 }}>
            <Title n={1}>المنتجات</Title>
            <div style={{ position: "relative" }}>
              <label style={{ height: 50, borderRadius: 25, border: "1.5px dashed #DFCBE3", background: "#FEFCFE", display: "flex", alignItems: "center", gap: 10, padding: "0 16px" }}>
                <Icon name="scan" color={C.accentMid} size={19} />
                <input aria-label="باركود المنتج أو اسمه" value={code} onChange={(e) => setCode(e.target.value)} placeholder="امسحي الباركود أو ابحثي باسم الدواء أو المستحضر"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCode(); } }}
                  style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 15, color: C.ink, minWidth: 0 }} />
                {code && (
                  <button type="button" aria-label="مسح البحث" onClick={() => setCode("")} style={{ width: 26, height: 26, borderRadius: 13, border: "none", background: "#F2EAF5", color: C.sub2, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                    <Icon name="x" color={C.sub2} size={14} />
                  </button>
                )}
              </label>
              {q && (
                <div style={{ position: "absolute", insetInline: 0, top: 56, zIndex: 20, borderRadius: 20, background: C.white, boxShadow: SH, border: "1px solid #F0E6F3", padding: 6, maxHeight: 320, overflowY: "auto" }}>
                  {hits.length === 0 ? (
                    <div style={{ padding: 12, fontSize: 13, color: C.muted, textAlign: "center" }}>لا توجد نتائج مطابقة.</div>
                  ) : hits.map((p) => {
                    const avail = stockOf(p.key);
                    const disabled = avail <= 0;
                    const title = p.name_ar ? `${p.name_ar} — ${p.name}` : p.name;
                    return (
                      <button key={p.key} type="button" disabled={disabled} onClick={() => addProduct(p)}
                        style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 14, border: "none", background: "transparent", textAlign: "right", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1 }}>
                        <Icon name="bottle" color={C.accentMid} size={17} />
                        <span style={{ flex: 1, lineHeight: 1.35, minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: C.ink }}>{title}</span>
                          <span style={{ fontSize: 12, color: C.sub2 }}>{disabled ? "نفد من المخزون" : `المتوفر ${avail} ${p.unit}`}</span>
                        </span>
                        <Amount n={p.price ?? 0} size={13.5} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {lines.length === 0 ? (
              <EmptyState icon="bottle" title="لا منتجات بعد" text="امسحي باركود المنتج أو اكتبي اسمه في خانة البحث أعلاه لإضافته للفاتورة." style={{ boxShadow: "none", border: "none" }} />
            ) : (
              <div>
                <div style={{ display: "flex", gap: 10, fontSize: 12, color: C.sub2, padding: "0 4px 6px", borderBottom: `1px solid ${C.line}` }}>
                  <div style={{ flex: 3 }}>المنتج</div><div style={{ flex: 1.4, textAlign: "center" }}>الكمية</div><div style={{ flex: 1.3, textAlign: "left" }}>السعر</div><div style={{ width: 30 }} />
                </div>
                {lines.map((l) => (
                  <div key={l.ref} style={{ display: "flex", gap: 10, alignItems: "center", padding: "12px 4px", borderBottom: `1px solid ${C.line}` }}>
                    <div style={{ flex: 3, display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                      <span style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, background: ICON_FILL, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="bottle" color={C.accentMid} size={18} /></span>
                      <div style={{ lineHeight: 1.4, minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700 }}>{l.label}</div>
                        <div style={{ fontSize: 12, color: C.sub2 }}>{money(l.unit_price)} للقطعة</div>
                      </div>
                    </div>
                    <div style={{ flex: 1.4, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                      <QtyBtn icon="minus" label="إنقاص" onClick={() => setLines(lines.map((x) => (x.ref === l.ref ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))} />
                      <span style={{ ...LATIN, minWidth: 20, textAlign: "center", fontSize: 16, fontWeight: 700 }}>{l.qty}</span>
                      <QtyBtn icon="plus" label="زيادة" disabled={l.qty >= stockOf(l.ref)} onClick={() => setLines(lines.map((x) => (x.ref === l.ref ? { ...x, qty: x.qty + 1 } : x)))} />
                    </div>
                    <div style={{ flex: 1.3, textAlign: "left" }}><Amount n={l.qty * l.unit_price} size={14.5} /></div>
                    <button type="button" aria-label="حذف المنتج" onClick={() => setLines(lines.filter((x) => x.ref !== l.ref))} style={{ width: 30, height: 30, borderRadius: 15, border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="trash" color={C.muted} size={16} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ---------- total & sell ---------- */}
          <div className={css.cSum} style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
            <div style={{ borderRadius: 28, padding: "20px 22px", backgroundColor: C.accent, backgroundImage: GRAD, boxShadow: "0 16px 34px rgba(123,70,135,0.32), inset 0 1px 0 rgba(255,255,255,0.25)", color: C.white, position: "relative", overflow: "hidden" }}>
              <div style={{ position: "absolute", bottom: -80, right: -60, width: 240, height: 240, borderRadius: 120, background: "radial-gradient(circle, rgba(200,160,220,0.35) 0%, rgba(200,160,220,0) 70%)" }} />
              <div style={{ position: "relative", display: "flex", justifyContent: "space-between", fontSize: 13, color: C.onDark }}><span>عدد القطع</span><span style={LATIN}>{count}</span></div>
              {isFree && total > 0 && (
                <div style={{ position: "relative", display: "flex", justifyContent: "space-between", fontSize: 13, color: C.onDark, marginTop: 6 }}>
                  <span>قيمة البيع</span><span style={LATIN}>{money(total, false)} ل.س</span>
                </div>
              )}
              <div style={{ position: "relative", height: 1, background: "rgba(255,255,255,0.18)", margin: "12px 0" }} />
              <div style={{ position: "relative", fontSize: 13, color: C.onDark }}>{payMode === "gift" ? "المطلوب (هدية)" : payMode === "withdrawal" ? "المطلوب (سحب للمركز)" : "المطلوب"}</div>
              <div style={{ position: "relative", display: "flex", alignItems: "baseline", gap: 6 }}>
                <span style={{ ...LATIN, fontSize: 40, fontWeight: 700, lineHeight: 1.2 }}>{money(due, false)}</span><span style={{ fontSize: 15 }}>ل.س</span>
              </div>
            </div>

            <div style={{ ...PANEL, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
              <Title n={2}>طريقة الدفع / الصرف</Title>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {([["cash", "نقدي"], ["card", "بطاقة"], ["gift", "هدية"], ["withdrawal", "سحب"]] as const).map(([k, label]) => {
                  const on = payMode === k;
                  return (
                    <button key={k} type="button" onClick={() => setPayMode(k)} style={{ height: 46, borderRadius: 23, padding: "0 14px", display: "flex", alignItems: "center", gap: 10, color: C.ink, ...(on ? SELECTED : OFF) }}>
                      <span style={{ width: 14, height: 14, borderRadius: 7, flexShrink: 0, ...(on ? { background: C.accent, border: "3px solid #F1E3F6", boxShadow: "0 0 0 1.5px #7B4687" } : { border: "1.5px solid #D1C0D5", background: C.white }) }} />
                      <span style={{ flex: 1, textAlign: "right", fontSize: 14, fontWeight: 700 }}>{label}</span>
                    </button>
                  );
                })}
              </div>
              {isFree && (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, borderRadius: 14, padding: "8px 12px", background: C.tint, color: "#74457F", fontSize: 12, fontWeight: 600 }}>
                    <Icon name="info" color={C.accentMid} size={16} />
                    <span>{payMode === "gift" ? "تُخصم من المخزون كهدية لعميلة ولا تدخل في الإيرادات أو الصندوق." : "تُخصم من المخزون كسحب للاستخدام في المركز ولا تدخل في الإيرادات أو الصندوق."}</span>
                  </div>
                  <input aria-label="ملاحظة (اختياري)" value={note} onChange={(e) => setNote(e.target.value)}
                    placeholder={payMode === "gift" ? "ملاحظة (اختياري): اسم الزبونة أو سبب الهدية" : "ملاحظة (اختياري): الغرفة أو سبب السحب"}
                    style={{ height: 40, borderRadius: 14, border: "1px solid #E7D9EB", background: "#FEFCFE", padding: "0 12px", fontSize: 13, color: C.ink, outline: "none" }} />
                </>
              )}
            </div>

            <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
              {err && <ErrorNote>{err}</ErrorNote>}
              {done !== null && (
                <div className={css.success} role="status">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: C.okDeep, fontSize: 15, fontWeight: 700 }}>
                    <Icon name="check" color={C.okDeep} size={19} />تم التسجيل{done ? <> · فاتورة <span dir="ltr" style={LATIN}>{done}</span></> : null}
                  </div>
                </div>
              )}
              {missing && <div style={{ fontSize: 12.5, color: C.sub2, textAlign: "center" }}>{missing}</div>}
              <button type="button" onClick={sell} disabled={!!missing || busy} style={{ height: 62, borderRadius: 31, border: "none", backgroundColor: C.accent, backgroundImage: GRAD, boxShadow: "0 16px 34px rgba(123,70,135,0.32), inset 0 1px 0 rgba(255,255,255,0.25)", color: C.white, fontSize: 17, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", gap: 9, opacity: missing || busy ? 0.55 : 1 }}>
                <Icon name="print" color={C.white} size={20} />
                {busy ? "جارٍ التسجيل…" : payMode === "gift" ? "تأكيد الهدية وطباعة الإيصال" : payMode === "withdrawal" ? "تأكيد السحب وطباعة الإيصال" : "قبول البيع وطباعة الفاتورة"}
              </button>
            </div>
          </div>
        </div>
      )}
      <ReturnDialog
        open={retOpen}
        onClose={() => setRetOpen(false)}
        products={products}
        staffName={staff?.name}
        onDone={(row) => {
          receipt.print(row, { staff: staff?.name });
          setDone(row.no ? `${row.no} (مرتجع)` : "مرتجع");
        }}
      />
      {receipt.node}
    </AdminShell>
  );
}
