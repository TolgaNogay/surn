"use client";

import { PanelShell } from "@/components/panel-shell";
import { SessionGate } from "@/components/session-gate";
import { TwoFactor } from "@/components/two-factor";

export default function SecurityPage() {
  return (
    <SessionGate page="home">
      <PanelShell path="/security">
        <TwoFactor />
      </PanelShell>
    </SessionGate>
  );
}
