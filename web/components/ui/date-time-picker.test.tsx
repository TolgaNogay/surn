import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DateTimePicker } from "./date-time-picker";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 21, 9));
});
afterEach(() => vi.useRealTimers());

function picker() {
  const onChange = vi.fn();
  const view = render(<DateTimePicker label="Tarih ve saat" value="2026-12-22T14:30" min="2026-12-21T10:00" max="2027-01-10T23:59" timezone="Europe/Istanbul" onChange={onChange} />);
  return { ...view, onChange };
}

it("uses the custom calendar and ChoiceMenu time controls, committing only on apply", async () => {
  const { onChange, container } = picker();
  expect(container.querySelector('input[type="datetime-local"]')).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Tarih ve saat" }));
  expect(await screen.findByRole("grid", { name: "Aralık 2026" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /23 Aralık 2026/ }));
  await userEvent.click(screen.getByRole("button", { name: "Saat 14" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "12" }));
  await userEvent.click(screen.getByRole("button", { name: "Dakika 30" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "45" }));
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Uygula" }));
  expect(onChange).toHaveBeenCalledWith("2026-12-23T12:45");
});

it("disables out-of-range dates and month navigation", async () => {
  picker();
  await userEvent.click(screen.getByRole("button", { name: "Tarih ve saat" }));
  expect(await screen.findByRole("button", { name: /20 Aralık 2026/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Önceki ay" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Sonraki ay" }));
  expect(screen.getByRole("grid", { name: "Ocak 2027" })).toBeVisible();
  expect(screen.getByRole("button", { name: /11 Ocak 2027/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Sonraki ay" })).toBeDisabled();
});

it("supports keyboard date navigation and discards a draft on Escape", async () => {
  const { onChange } = picker();
  await userEvent.click(screen.getByRole("button", { name: "Tarih ve saat" }));
  const day = await screen.findByRole("button", { name: /22 Aralık 2026/ });
  await userEvent.click(day);
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: /23 Aralık 2026/ })).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Escape}");
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Tarih ve saat" }));
  expect(await screen.findByRole("button", { name: /22 Aralık 2026/ })).toHaveAttribute("aria-pressed", "true");
});
