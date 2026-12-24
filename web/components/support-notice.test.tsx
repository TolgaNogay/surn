import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { stubApi } from "@/test-utils";
import { SupportNotice } from "./support-notice";

beforeEach(() => {
  localStorage.clear();
  document.cookie = "surn_support_notice=; Max-Age=0; Path=/";
});

it("shows support once and remembers dismissal in this browser", async () => {
  stubApi({ "GET /api/settings/advanced": { status: 200, body: { sponsorshipReminders: "enabled" } } });
  const view = render(<SupportNotice />);
  expect(await screen.findByRole("link", { name: "Destek seçeneklerine bak" })).toHaveAttribute("href", "/sponsor");
  await userEvent.click(screen.getAllByRole("button", { name: "Destek hatırlatmasını kalıcı olarak kapat" })[1]);
  expect(localStorage.getItem("support-notice-dismissed")).toBe("yes");
  expect(document.cookie).toContain("surn_support_notice=closed");
  view.unmount();
  render(<SupportNotice />);
  await waitFor(() => expect(screen.queryByRole("link", { name: "Destek seçeneklerine bak" })).not.toBeInTheDocument());
});

it("respects the sponsorship reminder setting", async () => {
  const fetch = stubApi({ "GET /api/settings/advanced": { status: 200, body: { sponsorshipReminders: "disabled" } } });
  const { container } = render(<SupportNotice />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});
