import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeNext } from "@/lib/workspaces";
import { Card } from "@/components/ui";
import { DraftNotice, LegalSections } from "@/components/legal-document";
import { LegalAcceptForm } from "@/components/legal-accept-form";
import { TERMS, TERMS_TITLE, PRIVACY, PRIVACY_TITLE } from "@/lib/legal-texts";
import { LEGAL_VERSION } from "@/lib/legal";

export const dynamic = "force-dynamic";

export default async function LegalAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const dest = safeNext(next);
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/termos/aceite")}`);
  if (!user.needsLegalAcceptance) redirect(dest);

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-4">
      <div>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">Termos de Uso e Privacidade</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Para continuar usando o DataPulse, leia e aceite os documentos abaixo (versão {LEGAL_VERSION}).
        </p>
      </div>
      <DraftNotice />
      <Card className="max-h-[50vh] space-y-8 overflow-y-auto p-6">
        <div>
          <h2 className="mb-3 text-lg font-semibold">{TERMS_TITLE}</h2>
          <LegalSections sections={TERMS} />
        </div>
        <div>
          <h2 className="mb-3 text-lg font-semibold">{PRIVACY_TITLE}</h2>
          <LegalSections sections={PRIVACY} />
        </div>
      </Card>
      <Card className="p-6">
        <LegalAcceptForm next={dest} />
      </Card>
    </div>
  );
}
