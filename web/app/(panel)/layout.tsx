import { PanelShell } from "@/components/panel-shell";
import { SessionGate } from "@/components/session-gate";

export default function PanelLayout({ children }: LayoutProps<"/">) {
  return (
    <SessionGate page="home">
      <PanelShell>{children}</PanelShell>
    </SessionGate>
  );
}
