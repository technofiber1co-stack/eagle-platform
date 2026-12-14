import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "@fontsource/cairo/400.css";
import "@fontsource/cairo/500.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";
import "./globals.css";
import { PwaRegister } from "./pwa-register";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host") || "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  const socialImage = `${protocol}://${host}/og.png`;
  return {
    title: {
      default: "AMIRA-SYS | نظام طلبات الصيانة",
      template: "%s | AMIRA-SYS",
    },
    description: "منصة داخلية لإدارة دورة طلبات صيانة الإنترنت ومتابعة الفرق.",
    manifest: "/manifest.webmanifest",
    openGraph: {
      title: "AMIRA-SYS — نظام طلبات الصيانة",
      description: "إدارة طلبات الصيانة من استقبال الشكوى حتى الإغلاق والأرشفة.",
      type: "website",
      locale: "ar_SY",
      images: [{ url: socialImage, width: 1200, height: 630, alt: "AMIRA-SYS — نظام طلبات الصيانة" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "AMIRA-SYS — نظام طلبات الصيانة",
      description: "إدارة طلبات الصيانة من استقبال الشكوى حتى الإغلاق والأرشفة.",
      images: [socialImage],
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#111214",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}<PwaRegister /></body>
    </html>
  );
}
