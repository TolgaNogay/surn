import { ReleaseDetails } from "@/components/release-details";
import { SessionGate } from "@/components/session-gate";

export default function ReleaseDetailsPage() {
  return <SessionGate page="home"><ReleaseDetails /></SessionGate>;
}
