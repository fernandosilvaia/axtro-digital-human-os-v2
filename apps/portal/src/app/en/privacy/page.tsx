import { LegalPage, legalMetadata } from "../../legal-intl";

export const metadata = legalMetadata("en", "privacy");

export default function PrivacyPage() {
  return <LegalPage locale="en" kind="privacy" />;
}
