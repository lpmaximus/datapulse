import { LegalPage } from "@/components/legal-document";
import { PRIVACY, PRIVACY_TITLE } from "@/lib/legal-texts";

export const metadata = { title: `${PRIVACY_TITLE} — DataPulse` };

export default function PrivacyPage() {
  return <LegalPage title={PRIVACY_TITLE} sections={PRIVACY} />;
}
