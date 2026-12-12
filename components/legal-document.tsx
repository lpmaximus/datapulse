import Link from "next/link";
import type { LegalSection } from "@/lib/legal-texts";
import { LEGAL_IS_DRAFT, LEGAL_VERSION } from "@/lib/legal";

export function DraftNotice() {
  if (!LEGAL_IS_DRAFT) return null;
  return (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
      Texto provisório da fase beta, em revisão jurídica. Os trechos marcados como [A DEFINIR] serão preenchidos na
      versão definitiva, que será apresentada para novo aceite.
    </p>
  );
}

export function LegalSections({ sections }: { sections: LegalSection[] }) {
  return (
    <div className="space-y-5">
      {sections.map((s) => (
        <section key={s.title}>
          <h2 className="text-[15px] font-semibold text-ink">{s.title}</h2>
          {s.paragraphs.map((p, i) => (
            <p key={i} className="mt-1.5 text-sm leading-relaxed text-ink-soft">
              {p}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}

export function LegalPage({ title, sections }: { title: string; sections: LegalSection[] }) {
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-6">
      <div>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{title}</h1>
        <p className="mt-1 text-xs text-ink-faint">Versão {LEGAL_VERSION}</p>
      </div>
      <DraftNotice />
      <LegalSections sections={sections} />
      <p className="border-t border-line pt-4 text-xs text-ink-faint">
        <Link href="/termos" className="underline">Termos de Uso</Link>
        {" · "}
        <Link href="/privacidade" className="underline">Política de Privacidade</Link>
      </p>
    </div>
  );
}
