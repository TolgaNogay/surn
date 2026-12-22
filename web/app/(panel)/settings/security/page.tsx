import { SecurityPanels } from "@/components/security-panels";
import { ChangePassword } from "@/components/change-password";
import { TwoFactor } from "@/components/two-factor";
import { Passkeys } from "@/components/passkeys";

export default function SecurityPage() {
  return (
    <div className="space-y-6">
      <div className="grid items-stretch gap-6 xl:grid-cols-2">
        <ChangePassword />
        <TwoFactor />
      </div>
      <SecurityPanels />
      <Passkeys />
    </div>
  );
}
