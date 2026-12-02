"use client";

/**
 * Public QR landing hub — served at https://fatema.beauty/qr
 * Mobile-first luxury link card opened when a client scans the centre's QR code.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, Logo } from "@/components/ui";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { publicBookingInfo } from "@/lib/db/publicBooking";
import { useQuery } from "@/lib/db/query";
import { APP_ORIGIN, DOMAIN } from "@/lib/hosts";
import { R } from "@/lib/routes";
import { C, DARK, SHB } from "@/lib/tokens";
import s from "../site/site.module.css";

const WA_ICON = "M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1";

export default function QrHubPage() {
  const { data: info } = useQuery(["public", "booking-info"], publicBookingInfo);
  const [hosts, setHosts] = useState({ book: "", app: "", store: "", site: "" });

  useEffect(() => {
    if (window.location.hostname.endsWith(DOMAIN)) {
      setHosts({
        book: `https://book.${DOMAIN}`,
        app: APP_ORIGIN,
        store: `https://store.${DOMAIN}`,
        site: `https://${DOMAIN}`,
      });
    }
  }, []);

  const bookHref = hosts.book ? `${hosts.book}/` : "/book/";
  const appHref = hosts.app ? `${hosts.app}${R.Login}` : R.Login;
  const storeHref = hosts.store ? `${hosts.store}/` : R.P_Store;
  const siteHref = hosts.site ? `${hosts.site}/` : R.Site;

  const waDigits = info?.centre?.whatsapp?.replace(/\D/g, "") ?? "";
  const waHref = waDigits ? `https://wa.me/${waDigits}` : null;
  const telDigits = info?.centre?.phone?.replace(/[^\d+]/g, "") ?? "";
  const telHref = telDigits ? `tel:${telDigits}` : null;

  const links: {
    title: string;
    sub: string;
    href: string;
    icon: string;
    primary?: boolean;
    external?: boolean;
  }[] = [
    {
      title: "احجزي موعدكِ الآن",
      sub: "اختاري الخدمة واليوم والوقت المناسب في دقيقة",
      href: bookHref,
      icon: "cal",
      primary: true,
    },
    {
      title: "تطبيق فاطمة بيوتي",
      sub: "متابعة دوركِ، رحلة بشرتكِ، باقاتكِ والروتين اليومي",
      href: appHref,
      icon: "sparkle",
    },
    {
      title: "صيدلية فاطمة بيوتي",
      sub: "تسوّقي منتجات العناية المختارة من أخصائيات المركز",
      href: storeHref,
      icon: "bag",
    },
    {
      title: "الموقع الرسمي والخدمات",
      sub: "تعرّفي على الجلسات، الباقات، والأسعار",
      href: siteHref,
      icon: "star",
    },
  ];

  return (
    <div className={s.page} dir="rtl" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <div className={s.halo1} aria-hidden />
      <div className={s.halo2} aria-hidden />

      <main
        style={{
          position: "relative",
          zIndex: 1,
          width: "100%",
          maxWidth: 520,
          margin: "0 auto",
          padding: "28px 18px 36px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          flex: 1,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            textAlign: "center",
            gap: 8,
            padding: "8px 0 4px",
          }}
        >
          <Logo height={76} />
          <span className={s.eyebrow} style={{ marginTop: 4 }}>مركز العناية بالبشرة</span>
          <h1
            style={{
              margin: "2px 0 0",
              fontSize: 25,
              fontWeight: 700,
              color: C.ink,
              lineHeight: 1.3,
            }}
          >
            أهلاً بكِ في <span style={{ color: C.accent }}>فاطمة بيوتي</span>
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: C.sub, lineHeight: 1.6, maxWidth: 380 }}>
            كل ما تحتاجينه من حجز الجلسات، الصيدلية، والتواصل المباشر مع فريق المركز في مكان واحد.
          </p>
        </div>

        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
          {links.map((item) => (
            <Link
              key={item.title}
              href={item.href}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: "14px 16px",
                borderRadius: 24,
                textDecoration: "none",
                transition: "transform 0.16s ease",
                ...(item.primary
                  ? {
                      ...DARK,
                      border: "1px solid rgba(255,255,255,0.22)",
                    }
                  : {
                      background: "rgba(255,255,255,0.86)",
                      backdropFilter: "blur(14px)",
                      border: "1px solid #FFFFFF",
                      boxShadow: SHB,
                      color: C.ink,
                    }),
              }}
            >
              <span
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: item.primary
                    ? "rgba(255,255,255,0.16)"
                    : "linear-gradient(145deg, #F6EEF9, #E6D3EE)",
                }}
              >
                <Icon name={item.icon} color={item.primary ? "#FFFFFF" : C.accent} size={22} stroke={1.9} />
              </span>
              <div style={{ flex: 1, minWidth: 0, lineHeight: 1.4 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: item.primary ? "#FFFFFF" : C.ink }}>
                  {item.title}
                </div>
                <div style={{ fontSize: 12.5, color: item.primary ? "#EDE0F2" : C.sub2, marginTop: 1 }}>
                  {item.sub}
                </div>
              </div>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: item.primary ? "rgba(255,255,255,0.14)" : "#F6EEF9",
                }}
              >
                <Icon name="arrow" color={item.primary ? "#FFFFFF" : C.accent} size={16} stroke={2} />
              </span>
            </Link>
          ))}
        </div>

        {(waHref || telHref) && (
          <div style={{ width: "100%", display: "flex", gap: 10 }}>
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  flex: 1,
                  height: 54,
                  borderRadius: 22,
                  background: "#EAF6EF",
                  border: "1px solid #CBE7D6",
                  color: C.okDeep,
                  fontSize: 14.5,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  textDecoration: "none",
                  boxShadow: SHB,
                }}
              >
                <Icon name={WA_ICON} color={C.okDeep} size={20} stroke={1.9} />
                واتساب المركز
              </a>
            )}
            {telHref && (
              <a
                href={telHref}
                style={{
                  flex: 1,
                  height: 54,
                  borderRadius: 22,
                  background: "rgba(255,255,255,0.86)",
                  border: "1px solid #FFFFFF",
                  color: C.accent,
                  fontSize: 14.5,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  textDecoration: "none",
                  boxShadow: SHB,
                }}
              >
                <Icon name="phone" color={C.accent} size={19} stroke={1.9} />
                اتصال مباشر
              </a>
            )}
          </div>
        )}

        <InstallPrompt style={{ width: "100%" }} />

        <div
          style={{
            marginTop: "auto",
            paddingTop: 10,
            textAlign: "center",
            fontSize: 12.5,
            color: C.sub2,
            lineHeight: 1.7,
          }}
        >
          <div>حمص · الدبلان · مقابل جامع الحسامي · بناء أبو الخير · الطابق الأول</div>
          <div className="latin" dir="ltr" style={{ fontSize: 12, marginTop: 2 }}>
            © {new Date().getFullYear()} Fatema Beauty — Skin Care Center
          </div>
        </div>
      </main>
    </div>
  );
}
