"use client";

import { PanelShell } from "@/components/panel-shell";
import { SessionGate } from "@/components/session-gate";

export default function HomePage() {
  return (
    <SessionGate page="home">
      <PanelShell path="/">
        <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-8 text-center">
          <div className="space-y-1">
            <p className="font-medium">Henüz projen yok.</p>
            <p className="text-sm text-muted-foreground">Proje ekleme bir sonraki sürümde geliyor.</p>
          </div>
        </div>
      </PanelShell>
    </SessionGate>
  );
}
