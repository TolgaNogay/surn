import type { Metadata } from "next";
import { Geist_Mono, Inter_Tight } from "next/font/google";
import { PageTitle } from "@/components/page-title";
import { HEAD_SCRIPT } from "@/lib/head-script";
import { FALLBACK } from "@/lib/languages";
import "./globals.css";

// latin-ext carries the Turkish letters ğ, ş, ı and İ. Korean comes from the fonts of the system.
const sans = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin", "latin-ext"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  description: "Deploy panel for your own server",
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "https://surn.dev/icons/icon-512.png", type: "image/png", sizes: "512x512" }],
    shortcut: ["https://surn.dev/icons/icon-512.png"],
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The head script sets the class and language before React starts.
    <html lang={FALLBACK} className={`${sans.variable} ${mono.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body><PageTitle />{children}</body>
    </html>
  );
}
