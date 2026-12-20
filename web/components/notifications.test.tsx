import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { stubApi } from "@/test-utils";
import { Notifications } from "./notifications";

it("shows only the result of the requested test email", async () => {
  const target = { ID: 42, State: "queued" };
  stubApi({
    "GET /api/notifications/history?channel=email": { status: 200, body: [] },
    "GET /api/notifications/email": { status: 200, body: {
      Configured: true, Enabled: true, Provider: "resend", Events: [], Secret: "", From: "a@example.invalid", To: "b@example.invalid",
    } },
    "POST /api/notifications/email/test": { status: 200, body: { id: 42 } },
    "GET /api/notifications/history": { status: 200, body: [{ ID: 43, State: "sent" }, target] },
  });
  render(<Notifications channel="email" />);
  const button = await screen.findByRole("button", { name: "Test gönder" });
  await userEvent.click(button);
  expect(await screen.findByText("Kuyrukta")).toBeVisible();
  target.State = "sent";
  expect(await screen.findByText("Gönderildi", {}, { timeout: 3000 })).toBeVisible();
  target.State = "failed";
  await userEvent.click(button);
  expect(await screen.findByText("Gönderilemedi")).toBeVisible();
});

it("offers opt-in critical mentions on Discord", async () => {
  stubApi({
    "GET /api/notifications/discord": { status: 200, body: {
      Configured: true, Enabled: true, Events: ["failed"], Secret: "",
    } },
    "PUT /api/notifications/discord": { status: 204 },
  });
  render(<Notifications channel="discord" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Kritik olaylarda etiketleme Etiketleme" }));
  await user.click(await screen.findByRole("menuitemradio", { name: "@here ile etiketle" }));
  await user.click(screen.getByRole("button", { name: "Kaydet" }));
  expect(await screen.findByText("Kaydedildi")).toBeVisible();
  expect(screen.getByRole("button", { name: /Kritik olaylarda etiketleme @here/ })).toBeVisible();
});
