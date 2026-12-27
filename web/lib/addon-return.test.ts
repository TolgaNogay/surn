import { expect, it } from "vitest";
import { addonReturnPath } from "./addon-return";

it("keeps local add-on deep links and their query strings", () => {
  for (const path of ["/api/addons/dozzle/ui/", "/api/addons/netdata/ui/logs?x=1&y=2"]) {
    expect(addonReturnPath(path)).toBe(path);
  }
});

it("ignores external URLs and paths outside the supported interfaces", () => {
  for (const path of ["//example.org", "https://example.org", "/api/me", "/api/addons/dozzle/ui-other",
    "/api/addons/dozzle/ui/../other", "/api/addons/netdata/ui/%2e%2e/x", "/api/addons/netdata/ui/%5c"]) {
    expect(addonReturnPath(path)).toBe("");
  }
});
