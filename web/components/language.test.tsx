import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useLanguage } from "@/lib/language";
import { LanguageChoice, LanguageMenu } from "./language";

const browserSpeaks = (...languages: string[]) => vi.stubGlobal("navigator", { ...navigator, userAgent: navigator.userAgent, languages });
const Current = () => <output>{useLanguage().language}</output>;
beforeEach(() => localStorage.clear());

it.each([
  [["de-AT", "en"], "de"],
  [["es-ES", "ko-KR", "en"], "ko"],
  [["es", "pt"], "en"],
  [[], "en"],
])("starts in the first language of the browser that it knows: %j", (wanted, language) => {
  browserSpeaks(...wanted);
  render(<Current />);
  expect(screen.getByRole("status")).toHaveTextContent(language);
  expect(document.documentElement.lang).toBe(language);
});

it("changes the language on the settings page, and goes back to the browser's", async () => {
  render(<LanguageChoice />);
  expect(screen.getByRole("radio", { name: /Tarayıcının dili/ })).toBeChecked();
  await userEvent.click(screen.getByRole("radio", { name: /한국어/ }));
  expect(localStorage.getItem("language")).toBe("ko");
  expect(document.documentElement.lang).toBe("ko");
  await userEvent.click(screen.getByRole("radio", { name: /브라우저 언어/ }));
  expect(localStorage.getItem("language")).toBeNull();
  expect(screen.getByRole("group", { name: "Dil" })).toBeInTheDocument();
});

it("changes the language from the menu beside the forms", async () => {
  render(<LanguageMenu />);
  await userEvent.click(screen.getByRole("button", { name: /^Dil:/ }));
  expect(await screen.findByRole("menuitemradio", { name: "Türkçe" })).toBeChecked();
  await userEvent.click(screen.getByRole("menuitemradio", { name: "Français" }));
  expect(await screen.findByRole("button", { name: /^Langue:/ })).toBeInTheDocument();
});

it("works without storage, and ignores a language it does not have", async () => {
  localStorage.setItem("language", "xx");
  render(<><Current /><LanguageChoice /></>);
  expect(screen.getByRole("status")).toHaveTextContent("tr");
  const blocked = () => {
    throw new Error("blocked");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
  await act(async () => screen.getByRole("radio", { name: /Deutsch/ }).click());
  expect(screen.getByRole("status")).toHaveTextContent("de");
});
