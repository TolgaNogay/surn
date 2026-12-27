import { expect, it } from "vitest";
import { isPublicIPv4 } from "./app-dialog";

it.each([
  ["212.64.201.177", true],
  ["8.8.8.8", true],
  ["10.0.0.4", false],
  ["172.16.0.4", false],
  ["192.168.1.10", false],
  ["127.0.0.1", false],
  ["169.254.1.1", false],
  ["not-an-ip", false],
])("classifies %s as public=%s", (address, expected) => {
  expect(isPublicIPv4(address)).toBe(expected);
});
