import { LegalPage } from "@/components/legal-document";
import { TERMS, TERMS_TITLE } from "@/lib/legal-texts";

export const metadata = { title: `${TERMS_TITLE} — DataPulse` };

export default function TermsPage() {
  return <LegalPage title={TERMS_TITLE} sections={TERMS} />;
}
