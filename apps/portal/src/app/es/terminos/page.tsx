import { LegalPage, legalMetadata } from "../../legal-intl";

export const metadata = legalMetadata("es", "terms");

export default function TermsPage() {
  return <LegalPage locale="es" kind="terms" />;
}
