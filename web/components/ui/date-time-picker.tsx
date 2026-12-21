"use client";

import { Popover } from "@base-ui/react/popover";
import { DIconChevronLeft, DIconChevronRight, DIconClock, DIconClose } from "@dokedu/icons/react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Label } from "@/components/ui/label";
import { useLanguage, useText } from "@/lib/language";

type Props = { label: string; value: string; min: string; max: string; timezone: string; disabled?: boolean; onChange: (value: string) => void };
const pad = (n: number) => String(n).padStart(2, "0");
const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localValue = (d: Date) => `${dateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

export function DateTimePicker(props: Props) {
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const id = useId();
  const date = new Date(props.value);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{props.label}</Label>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger id={id} aria-label={props.label} disabled={props.disabled} render={<Button type="button" variant="outline" className="h-auto min-h-11 w-full justify-between gap-3 px-3 py-2.5 text-left font-normal" />}>
          <span className="min-w-0"><span className="block truncate text-sm">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(date)}</span><span className="mt-0.5 block text-xs text-muted-foreground">{new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date)}</span></span>
          <DIconClock className="text-muted-foreground" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner align="end" sideOffset={8} className="z-50 outline-none">
            <Popover.Popup className="max-h-[var(--available-height)] w-[min(22rem,calc(100vw-2rem))] max-w-[var(--available-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl outline-none motion-safe:transition-[opacity,transform] motion-safe:duration-150 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0">
              {open && <CalendarPicker {...props} onApply={(value) => { props.onChange(value); setOpen(false); }} />}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <p className="text-xs text-muted-foreground">{props.timezone}</p>
    </div>
  );
}

function CalendarPicker({ label, value, min, max, timezone, onApply }: Props & { onApply: (value: string) => void }) {
  const t = useText();
  const { language } = useLanguage();
  const monthId = useId();
  const [first] = useState(() => new Date(Math.max(new Date(min).getTime(), Math.ceil((Date.now() + 60_000) / 60_000) * 60_000)));
  const last = new Date(max);
  const clamp = (date: Date) => new Date(Math.max(first.getTime(), Math.min(last.getTime(), date.getTime())));
  const [draft, setDraft] = useState(() => clamp(new Date(value)));
  const [month, setMonth] = useState(() => monthStart(clamp(new Date(value))));
  const grid = useRef<HTMLDivElement>(null);
  const fullDay = new Intl.DateTimeFormat(language, { dateStyle: "full" });
  const monthLabel = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(month);
  const offset = (month.getDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i));
  const validDay = (date: Date) => dateKey(date) >= dateKey(first) && dateKey(date) <= dateKey(last);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const previousMonth = new Date(month.getFullYear(), month.getMonth(), 0);
  const timeOn = (day: Date, hours = draft.getHours(), minutes = draft.getMinutes()) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
  const hours = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => timeOn(draft, hour, 59) >= first && timeOn(draft, hour, 0) <= last).map((hour): [string, string] => [pad(hour), pad(hour)]);
  const minutes = Array.from({ length: 60 }, (_, minute) => minute).filter((minute) => timeOn(draft, draft.getHours(), minute) >= first && timeOn(draft, draft.getHours(), minute) <= last).map((minute): [string, string] => [pad(minute), pad(minute)]);
  const firstFocusable = days.find((day) => day.getMonth() === month.getMonth() && validDay(day));
  const focusDay = dateKey(month) === dateKey(monthStart(draft)) ? dateKey(draft) : firstFocusable ? dateKey(firstFocusable) : "";

  function choose(date: Date, focus = false) {
    const next = clamp(timeOn(date));
    setDraft(next);
    setMonth(monthStart(next));
    if (focus) requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-date="${dateKey(next)}"]`)?.focus());
  }

  function keyboard(event: KeyboardEvent, date: Date) {
    const next = new Date(date);
    switch (event.key) {
      case "ArrowLeft": next.setDate(date.getDate() - 1); break;
      case "ArrowRight": next.setDate(date.getDate() + 1); break;
      case "ArrowUp": next.setDate(date.getDate() - 7); break;
      case "ArrowDown": next.setDate(date.getDate() + 7); break;
      case "Home": next.setDate(date.getDate() - (date.getDay() + 6) % 7); break;
      case "End": next.setDate(date.getDate() + 6 - (date.getDay() + 6) % 7); break;
      case "PageUp": next.setDate(1); next.setMonth(date.getMonth() - 1); next.setDate(Math.min(date.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate())); break;
      case "PageDown": next.setDate(1); next.setMonth(date.getMonth() + 1); next.setDate(Math.min(date.getDate(), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate())); break;
      default: return;
    }
    event.preventDefault(); choose(next, true);
  }

  return <>
    <div className="mb-4 flex items-start justify-between gap-3">
      <div><Popover.Title className="text-sm font-semibold">{label}</Popover.Title><p className="mt-1 text-xs text-muted-foreground">{timezone}</p></div>
      <Popover.Close aria-label={t("action.close")} render={<Button type="button" variant="ghost" size="icon-xs" />}><DIconClose /></Popover.Close>
    </div>
    <div className="mb-3 grid grid-cols-2 gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => { const next = clamp(new Date(Date.now() + 3_600_000)); setDraft(next); setMonth(monthStart(next)); }}>{t("datePicker.inOneHour")}</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => { const next = new Date(); next.setDate(next.getDate() + 1); next.setHours(3, 0, 0, 0); const clamped = clamp(next); setDraft(clamped); setMonth(monthStart(clamped)); }}>{t("datePicker.tomorrow")}</Button>
    </div>
    <div className="flex items-center justify-between border-t pt-3">
      <p id={monthId} aria-live="polite" className="text-sm font-medium capitalize">{monthLabel}</p>
      <div className="flex gap-1">
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("datePicker.previousMonth")} disabled={monthStart(previousMonth) < monthStart(first)} onClick={() => setMonth(monthStart(previousMonth))}><DIconChevronLeft /></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t("datePicker.nextMonth")} disabled={nextMonth > monthStart(last)} onClick={() => setMonth(nextMonth)}><DIconChevronRight /></Button>
      </div>
    </div>
    <div ref={grid} role="grid" aria-labelledby={monthId} className="mt-2">
      <div role="row" className="mb-1 grid grid-cols-7">{Array.from({ length: 7 }, (_, i) => <span key={i} role="columnheader" className="py-1.5 text-center text-[11px] text-muted-foreground">{new Intl.DateTimeFormat(language, { weekday: "short" }).format(new Date(2026, 0, 5 + i))}</span>)}</div>
      {Array.from({ length: 6 }, (_, week) => <div key={week} role="row" className="grid grid-cols-7 gap-1">{days.slice(week * 7, week * 7 + 7).map((date) => {
        const selected = dateKey(date) === dateKey(draft);
        return <div key={dateKey(date)} role="gridcell" aria-selected={selected}>
          <Button type="button" data-date={dateKey(date)} tabIndex={dateKey(date) === focusDay ? 0 : -1} aria-label={fullDay.format(date)} aria-pressed={selected} disabled={!validDay(date)} variant={selected ? "default" : "ghost"} className={`h-9 w-full p-0 text-xs tabular-nums ${date.getMonth() !== month.getMonth() ? "text-muted-foreground/50" : ""}`} onClick={() => choose(date)} onKeyDown={(event) => keyboard(event, date)}>{date.getDate()}</Button>
        </div>;
      })}</div>)}
    </div>
    <div className="mt-3 grid grid-cols-2 gap-3 border-t pt-3">
      <div className="space-y-1.5"><p className="text-xs text-muted-foreground">{t("datePicker.hour")}</p><ChoiceMenu label={t("datePicker.hour")} value={pad(draft.getHours())} options={hours} onChange={(hour) => setDraft(clamp(timeOn(draft, Number(hour))))} className="w-full font-mono" /></div>
      <div className="space-y-1.5"><p className="text-xs text-muted-foreground">{t("datePicker.minute")}</p><ChoiceMenu label={t("datePicker.minute")} value={pad(draft.getMinutes())} options={minutes} onChange={(minute) => setDraft(clamp(timeOn(draft, draft.getHours(), Number(minute))))} className="w-full font-mono" /></div>
    </div>
    <div className="mt-4 flex items-center justify-between gap-3 border-t pt-3"><p className="text-xs leading-5 text-muted-foreground">{new Intl.DateTimeFormat(language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(draft)}</p><Button type="button" onClick={() => onApply(localValue(draft))}>{t("datePicker.apply")}</Button></div>
  </>;
}
