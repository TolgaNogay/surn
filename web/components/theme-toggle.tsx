"use client";

import { DIconMoon, DIconSun } from "@dokedu/icons/react";
import { Button } from "@/components/ui/button";
import { useText } from "@/lib/language";
import { useTheme } from "@/lib/theme";

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  const t = useText();
  const Icon = dark ? DIconSun : DIconMoon;
  const label = t(dark ? "theme.toLight" : "theme.toDark");
  return (
    <Button variant="ghost" size="icon-lg" onClick={toggle} aria-label={label} title={label}>
      <Icon />
    </Button>
  );
}
