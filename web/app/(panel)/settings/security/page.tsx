import { SecurityPanels } from "@/components/security-panels";
import { TwoFactor } from "@/components/two-factor";

export default function SecurityPage() {
  return (
    <div className="space-y-6">
      <TwoFactor />
      <SecurityPanels />
    </div>
  );
}
