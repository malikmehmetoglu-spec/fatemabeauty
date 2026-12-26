"use client";

/**
 * «إرجاع أدوية / منتجات» — shared modal for Cashier & SimplePos.
 * Scans barcode or searches retail products, restores stock (+qty, reason 'return'),
 * issues a negative return invoice (credit note) deducting from revenue & cash/card,
 * and opens the receipt print dialog.
 */
import { useState } from "react";
import { EmptyState, ErrorNote, Icon, Modal } from "@/components/ui";
import { financeError, getInvoice, returnProducts, type InvoiceRow, type listSellables } from "@/lib/db/finance";
import { money } from "@/lib/format";
import { C, ICON_FILL, SELECTED, SH } from "@/lib/tokens";
import { Amount, LATIN, OFF } from "../parts";
import { locLabel, useLocations } from "../../inventory/dialogs";

type Products = Awaited<ReturnType<typeof listSellables>>["products"];
type ReturnLine = { ref: string; label: string; qty: number; unit_price: number };

const normSearch = (v: string) =>
  v.trim().toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

export function ReturnDialog({
  open,
  onClose,
  products,
  patientId,
  defaultName,
  staffName,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  products: Products;
  patientId?: string | null;
  defaultName?: string | null;
  staffName?: string | null;
  onDone?: (inv: InvoiceRow) => void;
}) {
  const L = useLocations();
  const [locSel, setLocSel] = useState("");
  const [code, setCode] = useState("");
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [method, setMethod] = useState<"cash" | "card">("cash");
  const [whoName, setWhoName] = useState(defaultName ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const locId = (locSel && L.active.some((l) => l.id === locSel) ? locSel : L.def?.id) ?? "";

  const q = normSearch(code);
  const hits = !q
    ? []
    : products
        .filter((x) => {
          if (x.barcode && x.barcode.trim() === code.trim()) return true;
          return normSearch(x.name).includes(q) || normSearch(x.name_ar ?? "").includes(q);
        })
        .slice(0, 8);

  const addProduct = (p: Products[number]) => {
    setErr(null);
    setCode("");
    const have = lines.find((l) => l.ref === p.key);
    setLines(
      have
        ? lines.map((l) => (l.ref === p.key ? { ...l, qty: l.qty + 1 } : l))
        : [...lines, { ref: p.key, qty: 1, label: p.name_ar ? `${p.name_ar} — ${p.name}` : p.name, unit_price: p.price ?? 0 }]
    );
  };

  const addCode = () => {
    const s = code.trim();
    if (!s) return;
    const exact = products.find((x) => x.barcode && x.barcode.trim() === s);
    const p = exact ?? (hits.length === 1 ? hits[0] : undefined);
    if (!p) {
      if (hits.length > 1) return;
      setErr("لم يُعثر على الدواء أو المنتج. تأكدي من الاسم أو الباركود.");
      return;
    }
    addProduct(p);
  };

  const total = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const count = lines.reduce((s, l) => s + l.qty, 0);

  const close = () => {
    if (busy) return;
    setCode("");
    setLines([]);
    setMethod("cash");
    setWhoName(defaultName ?? "");
    setNote("");
    setErr(null);
    onClose();
  };

  const submit = async () => {
    if (!lines.length || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const inv = await returnProducts({
        lines: lines.map((l) => ({ ref: l.ref, qty: l.qty })),
        method,
        patientId: patientId ?? null,
        walkInName: patientId ? null : (whoName.trim() || null),
        note: note.trim() || undefined,
        location: L.multi && locId ? locId : null,
      });
      if (inv) {
        const row = await getInvoice(inv.id).catch(
          () => ({ ...inv, patients: null, invoice_items: [], invoice_payments: [], appointments: null }) as unknown as InvoiceRow
        );
        onDone?.(row as InvoiceRow);
      }
      setCode("");
      setLines([]);
      setNote("");
      onClose();
    } catch (e) {
      setErr(financeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} title="إرجاع أدوية ومنتجات" width={620}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, borderRadius: 14, padding: "9px 12px", background: "#FCF1DE", color: "#7A4F10", fontSize: 12.5, fontWeight: 600 }}>
          <Icon name="refresh" color="#B07A1E" size={17} />
          <span>تُعاد الكميات إلى المخزون فوراً، ويُخصم المبلغ المُعاد من الإيرادات والمالية كفاتورة مرتجع.</span>
        </div>

        {/* Barcode / product search */}
        <div style={{ position: "relative" }}>
          <label style={{ height: 46, borderRadius: 23, border: "1.5px dashed #DFCBE3", background: "#FEFCFE", display: "flex", alignItems: "center", gap: 10, padding: "0 14px" }}>
            <Icon name="scan" color={C.accentMid} size={18} />
            <input
              aria-label="باركود الدواء أو اسمه للإرجاع"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCode(); } }}
              placeholder="امسحي باركود الدواء المُرجَع أو ابحثي باسمه"
              style={{ border: "none", outline: "none", background: "transparent", flex: 1, fontSize: 14, color: C.ink, minWidth: 0 }}
            />
            {code && (
              <button type="button" aria-label="مسح" onClick={() => setCode("")} style={{ width: 24, height: 24, borderRadius: 12, border: "none", background: "#F2EAF5", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon name="x" color={C.sub2} size={13} />
              </button>
            )}
          </label>
          {q && (
            <div style={{ position: "absolute", insetInline: 0, top: 52, zIndex: 30, borderRadius: 18, background: C.white, boxShadow: SH, border: "1px solid #F0E6F3", padding: 6, maxHeight: 260, overflowY: "auto" }}>
              {hits.length === 0 ? (
                <div style={{ padding: 10, fontSize: 13, color: C.muted, textAlign: "center" }}>لا توجد نتائج مطابقة.</div>
              ) : (
                hits.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => addProduct(p)}
                    style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 12, border: "none", background: "transparent", textAlign: "right", cursor: "pointer" }}
                  >
                    <Icon name="bottle" color={C.accentMid} size={16} />
                    <span style={{ flex: 1, fontSize: 13.5, fontWeight: 700, color: C.ink }}>
                      {p.name_ar ? `${p.name_ar} — ${p.name}` : p.name}
                    </span>
                    <Amount n={p.price ?? 0} size={13} />
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Returned items list */}
        {lines.length === 0 ? (
          <EmptyState compact icon="bottle" title="لا أصناف مُرجَعة بعد" text="ابحثي عن الدواء أو امسحي الباركود لإضافته إلى الإرجاع." style={{ boxShadow: "none", border: `1px solid ${C.line}` }} />
        ) : (
          <div style={{ borderRadius: 18, border: `1px solid ${C.line}`, padding: "4px 12px" }}>
            {lines.map((l) => (
              <div key={l.ref} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${C.line}` }}>
                <span style={{ width: 34, height: 34, borderRadius: 17, flexShrink: 0, background: ICON_FILL, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon name="bottle" color={C.accentMid} size={16} />
                </span>
                <div style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{l.label}</div>
                  <div style={{ fontSize: 12, color: C.sub2 }}>{money(l.unit_price)} للقطعة</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <button type="button" aria-label="إنقاص" onClick={() => setLines(lines.map((x) => (x.ref === l.ref ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))} style={{ width: 28, height: 28, borderRadius: 14, border: "1px solid #EADCF0", background: C.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Icon name="minus" color={C.accent} size={13} stroke={2.2} />
                  </button>
                  <span style={{ ...LATIN, minWidth: 20, textAlign: "center", fontSize: 15, fontWeight: 700 }}>{l.qty}</span>
                  <button type="button" aria-label="زيادة" onClick={() => setLines(lines.map((x) => (x.ref === l.ref ? { ...x, qty: x.qty + 1 } : x)))} style={{ width: 28, height: 28, borderRadius: 14, border: "1px solid #EADCF0", background: C.white, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Icon name="plus" color={C.accent} size={13} stroke={2.2} />
                  </button>
                </div>
                <Amount n={l.qty * l.unit_price} size={13.5} />
                <button type="button" aria-label="حذف" onClick={() => setLines(lines.filter((x) => x.ref !== l.ref))} style={{ width: 28, height: 28, border: "none", background: "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon name="trash" color={C.muted} size={15} />
                </button>
              </div>
            ))}
          </div>
        )}

        {L.multi && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, fontWeight: 600, color: C.sub }}>
            <Icon name="map" color={C.accentMid} size={16} />تُعاد الكمية إلى
            <select
              aria-label="موقع إعادة المخزون"
              value={locId}
              onChange={(e) => setLocSel(e.target.value)}
              style={{ height: 36, borderRadius: 18, border: "1px solid #EADCF0", background: C.white, padding: "0 12px", fontSize: 13, fontWeight: 600, color: C.ink, fontFamily: "inherit" }}
            >
              {L.active.map((l) => <option key={l.id} value={l.id}>{locLabel(l)}</option>)}
            </select>
          </label>
        )}

        {/* Refund method */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>طريقة إعادة المبلغ للزبونة</div>
          <div style={{ display: "flex", gap: 10 }}>
            {([["cash", "نقدي (من الدرج)"], ["card", "بطاقة"]] as const).map(([k, label]) => {
              const on = method === k;
              return (
                <button key={k} type="button" onClick={() => setMethod(k)} style={{ flex: 1, height: 44, borderRadius: 22, padding: "0 14px", display: "flex", alignItems: "center", gap: 8, color: C.ink, ...(on ? SELECTED : OFF) }}>
                  <span style={{ width: 13, height: 13, borderRadius: 7, flexShrink: 0, ...(on ? { background: C.accent, border: "3px solid #F1E3F6", boxShadow: "0 0 0 1.5px #7B4687" } : { border: "1.5px solid #D1C0D5", background: C.white }) }} />
                  <span style={{ fontSize: 13.5, fontWeight: 700 }}>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional customer name & reason */}
        <div style={{ display: "grid", gridTemplateColumns: patientId ? "1fr" : "1fr 1fr", gap: 10 }}>
          {!patientId && (
            <input
              aria-label="اسم الزبونة (اختياري)"
              value={whoName}
              onChange={(e) => setWhoName(e.target.value)}
              placeholder="اسم الزبونة (اختياري)"
              style={{ height: 42, borderRadius: 14, border: "1px solid #E7D9EB", background: "#FEFCFE", padding: "0 12px", fontSize: 13, color: C.ink, outline: "none" }}
            />
          )}
          <input
            aria-label="سبب الإرجاع (اختياري)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="سبب الإرجاع (اختياري)"
            style={{ height: 42, borderRadius: 14, border: "1px solid #E7D9EB", background: "#FEFCFE", padding: "0 12px", fontSize: 13, color: C.ink, outline: "none" }}
          />
        </div>

        {/* Summary box */}
        <div style={{ borderRadius: 20, padding: "14px 18px", background: "#FBEAF1", border: "1px solid #F4CEDE", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 12.5, color: C.danger, fontWeight: 600 }}>المبلغ المُعاد للزبونة ({count} قطعة)</div>
            {staffName && <div style={{ fontSize: 11.5, color: C.sub2 }}>بواسطة {staffName}</div>}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 5, color: C.danger }}>
            <span style={{ ...LATIN, fontSize: 28, fontWeight: 700 }}>{money(total, false)}</span>
            <span style={{ fontSize: 13, fontWeight: 600 }}>ل.س</span>
          </div>
        </div>

        {err && <ErrorNote>{err}</ErrorNote>}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button type="button" onClick={close} disabled={busy} style={{ height: 48, padding: "0 20px", borderRadius: 24, border: "1px solid #EADCF0", background: C.white, color: C.sub, fontSize: 14, fontWeight: 700 }}>
            إلغاء
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!lines.length || busy}
            style={{
              height: 48, padding: "0 24px", borderRadius: 24, border: "none",
              background: C.danger, color: C.white, fontSize: 14.5, fontWeight: 700,
              display: "inline-flex", alignItems: "center", gap: 8,
              opacity: !lines.length || busy ? 0.5 : 1,
            }}
          >
            <Icon name="refresh" color={C.white} size={17} />
            {busy ? "جارٍ الإرجاع…" : "تأكيد الإرجاع وإعادة المبلغ"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
