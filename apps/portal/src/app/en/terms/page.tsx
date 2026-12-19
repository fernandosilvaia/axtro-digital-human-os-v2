import { LegalPage, legalMetadata } from "../../legal-intl";

export const metadata = legalMetadata("en", "terms");

export default function TermsPage() {
  return <LegalPage locale="en" kind="terms" />;
}
