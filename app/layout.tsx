import type { Metadata, Viewport } from "next";
import Script from "next/script";

import { AppNavigation } from "@/components/app-navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: "OfferPilot",
  description: "八股主动回忆与算法复习的求职训练系统",
  applicationName: "OfferPilot",
  appleWebApp: { capable: true, title: "OfferPilot", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f5" },
    { media: "(prefers-color-scheme: dark)", color: "#181715" },
  ],
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html className="h-full antialiased" lang="zh-CN" suppressHydrationWarning>
      <body className="flex min-h-full flex-col lg:flex-row">
        <Script id="offerpilot-theme" strategy="beforeInteractive">
          {`try{const t=localStorage.getItem("offerpilot:theme");const d=t? t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light"}catch{}`}
        </Script>
        <AppNavigation />
        <div className="min-w-0 flex-1" id="main-content" tabIndex={-1}>{children}</div>
      </body>
    </html>
  );
}
