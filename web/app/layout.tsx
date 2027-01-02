import type { Metadata } from "next";
import "@fontsource-variable/geist-mono/wght.css";
import "@fontsource-variable/inter-tight/wght.css";
import { PageTitle } from "@/components/page-title";
import { PWAInstallPrompt } from "@/components/pwa-install-prompt";
import { PWARegister } from "@/components/pwa-register";
import { HEAD_SCRIPT } from "@/lib/head-script";
import { FALLBACK } from "@/lib/languages";
import "./globals.css";

export const metadata: Metadata = {
  description: "Deploy panel for your own server",
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml", sizes: "48x48" }],
    shortcut: ["/icon.svg"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Surn", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The head script sets the class and language before React starts.
    <html lang={FALLBACK} className="antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body><PageTitle /><PWARegister /><PWAInstallPrompt />{children}</body>
    </html>
  );
}
