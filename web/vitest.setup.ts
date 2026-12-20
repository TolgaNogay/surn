import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

// Most tests read the panel in Turkish. Reset before each, as a test may choose another language.
beforeEach(() => {
  Object.defineProperty(navigator, "languages", { value: ["tr-TR"], configurable: true });
});

// jsdom has no matchMedia. This one always says the system theme is light.
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});
