import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { DEMO_RELEASE_ID } from "@/lib/releases";
import { ReleaseDetails } from "./release-details";
import { ReleaseNotes } from "./release-notes";

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllEnvs();
});

it("loads release notes from the opaque URL and shows them on a full page", async () => {
  window.history.replaceState(null, "", "/settings/update/abc123");
  stubApi({ "GET /api/updates/abc123": { status: 200, body: {
    id: "abc123", version: "0.3.0", title: "Surn 0.3.0", body: "## İyileştirmeler\n\n- **Menüler** düzeltildi.\n- Yeni yayın sayfası.", publishedAt: "2026-12-21T10:00:00Z", url: "https://github.com/TolgaNogay/surn-releases/releases/tag/v0.3.0", prerelease: false,
  } } });
  render(<ReleaseDetails />);
  expect(await screen.findByRole("heading", { level: 1, name: "Surn 0.3.0" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "İyileştirmeler" })).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("link", { name: "GitHub’da görüntüle" })).toHaveAttribute("href", "https://github.com/TolgaNogay/surn-releases/releases/tag/v0.3.0");
});

it("shows demo notes without calling the release API in development", async () => {
  vi.stubEnv("NODE_ENV", "development");
  window.history.replaceState(null, "", `/settings/update/${DEMO_RELEASE_ID}`);
  const fetch = stubApi({});
  render(<ReleaseDetails />);
  expect(await screen.findByRole("heading", { level: 1, name: "Surn 0.3.0" })).toBeVisible();
  expect(screen.getByText("Demo")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("offers retry when fetching the release fails", async () => {
  window.history.replaceState(null, "", "/settings/update/abc123");
  stubApi({ "GET /api/updates/abc123": { status: 503, body: { error: "internal" } } });
  render(<ReleaseDetails />);
  expect(await screen.findByRole("button", { name: "Tekrar dene" })).toBeVisible();
});

it("renders release Markdown without executing HTML or unsafe links", () => {
  const { container } = render(<ReleaseNotes body={'## Changes\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert) and [source](https://github.com)\n\n```sh\ncurl example.com\n```'} />);
  expect(container.querySelector("script")).toBeNull();
  expect(screen.queryByRole("link", { name: "unsafe" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "source" })).toHaveAttribute("href", "https://github.com/");
  expect(screen.getByText("curl example.com")).toBeVisible();
});

it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,test", "vbscript:msgbox(1)"])("keeps an unsafe release-note URL inert: %s", (url) => {
  const { container } = render(<ReleaseNotes body={`[open](${url})\n\n<img src=x onerror=alert(1)>\n\n<svg onload=alert(1)>`} />);
  expect(screen.queryByRole("link", { name: "open" })).not.toBeInTheDocument();
  expect(container.querySelector("img,svg,script,iframe")).toBeNull();
});
