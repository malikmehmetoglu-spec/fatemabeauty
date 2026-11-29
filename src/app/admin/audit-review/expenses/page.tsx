"use client";

import { useState } from "react";
import { AdminShell } from "@/components/shell";
import { Card, ErrorNote, Icon, Loading, Tag } from "@/components/ui";
import { ExpenseForm } from "@/app/admin/finance/expenses/ExpenseDialog";
import { financeError, type Expense } from "@/lib/db/finance";
import { invalidate, useQuery } from "@/lib/db/query";
import { useSession } from "@/lib/supabase/session";
import { supabase } from "@/lib/supabase/client";
import { arDate, clock, dayKey, money } from "@/lib/format";
import { C } from "@/lib/tokens";

export default function AuditExpensesPage() {
  const { staff } = useSession();
  const today = dayKey();
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const myTodayQ = useQuery<Expense[]>(
    ["audit", "my-expenses", today, staff?.user_id ?? ""],
    async () => {
      if (!staff?.user_id) return [];
      const { data, error } = await supabase
        .from("expenses")
        .select("*")
        .eq("spent_on", today)
        .eq("created_by", staff.user_id)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as Expense[];
    },
    { enabled: !!staff?.user_id }
  );

  const items = myTodayQ.data ?? [];

  return (
    <AdminShell
      active="تسجيل المصروفات"
      title="تسجيل المصروفات"
      subtitle={`${arDate(new Date(`${today}T12:00:00`), { year: true })} · تسجيل السحوبات والمدفوعات اليومية وربطها بالمالية`}
    >
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18, alignItems: "start" }}>
        <Card padding={24} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: C.ink }}>إضافة مصروف أو سحب جديد</h2>
            <div style={{ fontSize: 12.5, color: C.sub2, marginTop: 4 }}>
              يُرحَّل البند مباشرة إلى صفحة المصاريف في المالية، ويُخصم من درج الصندوق عند تفعيل «دُفع من الصندوق».
            </div>
          </div>

          {savedMsg && (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderRadius: 14, background: "#E6F4EC", color: C.okDeep, fontSize: 13.5, fontWeight: 600 }}>
              <Icon name="check" color={C.okDeep} size={17} stroke={2.4} />
              <span>{savedMsg}</span>
            </div>
          )}

          <ExpenseForm
            submitLabel="حفظ المصروف"
            onSaved={(saved) => {
              setSavedMsg(`تم تسجيل «${saved.label}» (${saved.category}) بقيمة ${money(saved.amount)} وربطه بالمالية${saved.from_cash_box ? " والصندوق" : ""} بنجاح.`);
              invalidate("audit");
              invalidate("finance");
            }}
          />
        </Card>

        <Card padding={22} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: C.ink }}>البنود المسجّلة بواسطتكِ اليوم</h2>
            <div style={{ fontSize: 12, color: C.sub2, marginTop: 2 }}>للتأكد من البنود التي أدخلتِها اليوم دون تكرار</div>
          </div>

          {myTodayQ.error && <ErrorNote>{financeError(myTodayQ.error)}</ErrorNote>}

          {myTodayQ.loading ? (
            <Loading />
          ) : items.length === 0 ? (
            <div style={{ padding: "18px 0", fontSize: 13.5, color: C.sub2 }}>
              لم تسجّلي أي مصروفات اليوم بعد.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "12px 14px",
                    borderRadius: 18,
                    background: "#FAF6FC",
                    border: "1px solid #EFE4F3",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1, lineHeight: 1.45 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <b style={{ fontSize: 14, color: C.ink }}>{item.label}</b>
                      <Tag kind="lilac">{item.category}</Tag>
                      {item.from_cash_box && <Tag kind="amber">من الصندوق</Tag>}
                    </div>
                    <div style={{ fontSize: 12, color: C.sub2, marginTop: 2 }}>
                      <span className="latin">{clock(item.created_at)}</span>
                      {item.note ? ` · ${item.note}` : ""}
                    </div>
                  </div>
                  <b className="latin" style={{ fontSize: 14.5, color: C.accent, whiteSpace: "nowrap" }}>
                    {money(item.amount)}
                  </b>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </AdminShell>
  );
}