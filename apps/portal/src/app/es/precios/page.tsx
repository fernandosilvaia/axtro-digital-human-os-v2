import { IntlPricing, pricingMetadata } from "../../landing-intl";

export const dynamic = "force-dynamic";

export const metadata = pricingMetadata("es");

export default function PricingPage() {
  return <IntlPricing locale="es" />;
}
