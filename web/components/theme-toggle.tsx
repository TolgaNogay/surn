"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  const Icon = dark ? Sun : Moon;
  const label = dark ? "Açık moda geç" : "Koyu moda geç";
  return (
    <Button variant="ghost" size="icon-lg" onClick={toggle} aria-label={label} title={label}>
      <Icon aria-hidden="true" />
    </Button>
  );
}
