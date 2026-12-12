import { sha256Canonical } from "@axtro/domain";
import { MARY_DISCLOSURE, maryConfig } from "@/lib/closers/mary-policy";
import { GuestRoom } from "./guest-room";

export const dynamic = "force-dynamic";
export const metadata = { title: "Atendimento com Mary | Seguro de vida", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default function Appointment() {
  return <GuestRoom enabled={maryConfig(process.env) !== null} notice={MARY_DISCLOSURE} noticeHash={sha256Canonical(MARY_DISCLOSURE)} />;
}
