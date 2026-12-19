import { IntlLanding, landingMetadata } from "../landing-intl";

// Mesma regra da página em português: a demo e o mercado do visitante são
// lidos a cada requisição.
export const dynamic = "force-dynamic";

export const metadata = landingMetadata("es");

export default function LandingPage() {
  return <IntlLanding locale="es" />;
}
