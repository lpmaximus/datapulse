import type { Metadata } from "next";
import localFont from "next/font/local";
import { AppShell } from "@/components/top-nav";
import { getCurrentUser } from "@/lib/session";
import { getActiveNotice } from "@/lib/server/system-settings";
import "./globals.css";

// Geist + Geist Mono (SIL OFL), auto-hospedadas. O subconjunto latin já cobre
// os acentos do português (U+00C0–00FF).
const geist = localFont({
  src: [
    { path: "./fonts/geist-latin-gyByhwUx.woff2", weight: "100 900", style: "normal" },
  ],
  variable: "--font-geist",
  display: "swap",
});

const geistMono = localFont({
  src: [
    { path: "./fonts/geist-mono-latin-or3nQ6H-.woff2", weight: "100 900", style: "normal" },
  ],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "DataPulse — Inteligência para projetos em movimento",
  description:
    "Identificação antecipada da restrição dominante em projetos (TOC).",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, notice] = await Promise.all([getCurrentUser(), getActiveNotice()]);

  return (
    <html lang="pt-BR" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="min-h-screen bg-frame font-sans text-ink antialiased">
        {notice ? (
          <div
            role="status"
            className="border-b border-st-working/30 bg-st-working-bg px-4 py-2 text-center text-[13px] text-st-working-fg"
          >
            {notice}
          </div>
        ) : null}
        <AppShell user={user}>{children}</AppShell>
      </body>
    </html>
  );
}
