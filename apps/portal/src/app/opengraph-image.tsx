import { SITE_NAME } from "@/lib/site";
import { OG_PT, OG_SIZE, ogCard } from "./og-card";

export const alt = `${SITE_NAME}. ${OG_PT.quote} ${OG_PT.question} ${OG_PT.line}`;
export const size = OG_SIZE;
export const contentType = "image/png";

export default function OpenGraphImage() {
  return ogCard(OG_PT);
}
