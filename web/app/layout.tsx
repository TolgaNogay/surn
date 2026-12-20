import type { Metadata } from "next";
import { Geist_Mono, Inter_Tight } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

// latin-ext carries the Turkish letters ğ, ş, ı and İ.
const sans = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin", "latin-ext"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"] });

export const metadata: Metadata = {
  title: "Kloudera",
  description: "Kendi sunucunda deploy paneli",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script changes the class before React starts.
    <html lang="tr" className={`${sans.variable} ${mono.variable} antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
