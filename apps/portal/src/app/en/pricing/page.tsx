import { IntlPricing, pricingMetadata } from "../../landing-intl";

export const dynamic = "force-dynamic";

export const metadata = pricingMetadata("en");

export default function PricingPage() {
  return <IntlPricing locale="en" />;
}
