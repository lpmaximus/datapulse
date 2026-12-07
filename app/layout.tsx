import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AppShell } from "@/components/top-nav";
import { getCurrentUser } from "@/lib/session";
import { getActiveNotice } from "@/lib/server/system-settings";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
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
    <html lang="pt-BR" className={inter.variable}>
      <body className="min-h-screen bg-frame font-sans text-ink antialiased">
        {notice ? (
          <div
            role="status"
            className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900"
          >
            {notice}
          </div>
        ) : null}
        <AppShell user={user}>{children}</AppShell>
      </body>
    </html>
  );
}
