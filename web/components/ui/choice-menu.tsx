"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconChevronUpDown } from "@dokedu/icons/react";
import { Button } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { cn } from "@/lib/utils";

type Props = {
  label: string;
  value: string;
  options: readonly ([string, string] | [string, string, string])[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
};

export function ChoiceMenu({ label, value, options, onChange, disabled, className }: Props) {
  const current = options.find(([key]) => key === value)?.[1] ?? label;
  return (
    <Menu.Root>
      <Menu.Trigger
        disabled={disabled}
        aria-label={label === current ? label : label + " " + current}
        render={<Button type="button" size="lg" variant="outline" className={cn("min-w-0 max-w-full shrink justify-between gap-3 font-normal", className)} />}
      >
        <span className="truncate">{current}</span>
        <DIconChevronUpDown className="text-muted-foreground" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={6} className="z-[60] outline-none">
          <Menu.Popup className={cn(menuPopup, "max-h-[min(22rem,var(--available-height))] max-w-[min(30rem,var(--available-width))] min-w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto motion-safe:transition-[opacity,transform] motion-safe:duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:opacity-0")}>
            <Menu.RadioGroup value={value} onValueChange={onChange}>
              {options.map(([key, text, hint]) => (
                <Menu.RadioItem key={key} value={key} closeOnClick className={cn(menuRow, "items-start justify-between gap-3 data-checked:text-primary")}>
                  <span className="min-w-0 flex-1 space-y-0.5 break-words">
                    <span className="block">{text}</span>
                    {hint && <span className="block text-xs font-normal text-muted-foreground">{hint}</span>}
                  </span>
                  <Menu.RadioItemIndicator className="mt-0.5 shrink-0 text-primary"><DIconCheck className="size-4" /></Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
