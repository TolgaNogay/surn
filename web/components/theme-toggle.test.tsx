import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ThemeToggle } from "./theme-toggle";

let system: { matches: boolean; listeners: Set<() => void> };

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  system = { matches: false, listeners: new Set() };
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return system.matches;
    },
    addEventListener: (_: string, listener: () => void) => system.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => system.listeners.delete(listener),
  }));
});

const isDark = () => document.documentElement.classList.contains("dark");
const changeSystem = (dark: boolean) =>
  act(() => {
    system.matches = dark;
    system.listeners.forEach((listener) => listener());
  });

it("switches to dark, remembers it and stays there when the system changes", async () => {
  render(<ThemeToggle />);
  await userEvent.click(screen.getByRole("button", { name: "Koyu moda geç" }));
  expect(isDark()).toBe(true);
  expect(localStorage.getItem("theme")).toBe("dark");
  changeSystem(true);
  changeSystem(false);
  expect(isDark()).toBe(true);
  expect(screen.getByRole("button", { name: "Açık moda geç" })).toBeInTheDocument();
});

it("follows the system until a different theme is chosen", async () => {
  render(<ThemeToggle />);
  changeSystem(true);
  expect(isDark()).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Açık moda geç" }));
  expect(localStorage.getItem("theme")).toBe("light");
  // Going back to what the system uses means following it again.
  await userEvent.click(screen.getByRole("button", { name: "Koyu moda geç" }));
  expect(localStorage.getItem("theme")).toBeNull();
});
