import { ogAlt, ogCopy } from "../landing-intl";
import { OG_SIZE, ogCard } from "../og-card";

export const alt = ogAlt("es");
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return ogCard(ogCopy("es"));
}
