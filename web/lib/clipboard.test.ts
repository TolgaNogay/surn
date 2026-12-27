import { beforeEach, expect, it, vi } from "vitest";
import { copyToClipboard } from "./clipboard";

beforeEach(() => {
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });
  Object.defineProperty(document, "execCommand", { configurable: true, value: vi.fn(() => true) });
});

it("copies through the selection fallback on plain HTTP", async () => {
  expect(await copyToClipboard("panel-url")).toBe(true);
  expect(document.execCommand).toHaveBeenCalledWith("copy");
  expect(document.querySelector("textarea")).toBeNull();
});

it("uses the native clipboard in a secure context", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

  expect(await copyToClipboard("secure-url")).toBe(true);
  expect(writeText).toHaveBeenCalledWith("secure-url");
  expect(document.execCommand).not.toHaveBeenCalled();
});
