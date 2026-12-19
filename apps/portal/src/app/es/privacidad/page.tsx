import { LegalPage, legalMetadata } from "../../legal-intl";

export const metadata = legalMetadata("es", "privacy");

export default function PrivacyPage() {
  return <LegalPage locale="es" kind="privacy" />;
}
