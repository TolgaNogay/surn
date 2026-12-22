import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { Passkeys, PasskeyLogin } from "./passkeys";
import { api } from "@/lib/api";
import * as browser from "@/lib/passkeys";
import { ada, stubApi } from "@/test-utils";

it("confirms the password, registers with the browser and stores the response", async () => {
  vi.spyOn(browser, "passkeysSupported").mockReturnValue(true);
  stubApi({ "GET /api/passkeys": { status: 200, body: { available: true, keys: [] } } });
  const begin = vi.spyOn(api, "beginPasskeyRegistration").mockResolvedValue({ publicKey: {} as browser.CreationOptionsJSON });
  const credential = { id: "credential" } as Awaited<ReturnType<typeof browser.createPasskey>>;
  vi.spyOn(browser, "createPasskey").mockResolvedValue(credential);
  const finish = vi.spyOn(api, "finishPasskeyRegistration").mockResolvedValue({ id: 1, name: "Laptop", createdAt: 1, lastUsedAt: 0 });
  render(<Passkeys />);
  await userEvent.click(await screen.findByRole("button", { name: "Passkey ekle" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.type(within(dialog).getByLabelText("Passkey adı"), "Laptop");
  await userEvent.type(within(dialog).getByLabelText("Şifren"), "secret123");
  await userEvent.click(within(dialog).getByRole("button", { name: "Passkey ekle" }));
  await waitFor(() => expect(begin).toHaveBeenCalledWith("Laptop", "secret123"));
  await waitFor(() => expect(finish).toHaveBeenCalledWith(credential));
});

it("signs in using a verified browser credential", async () => {
  vi.spyOn(browser, "passkeysSupported").mockReturnValue(true);
  vi.spyOn(api, "passkeyStatus").mockResolvedValue({ available: true });
  vi.spyOn(api, "beginPasskeyLogin").mockResolvedValue({ publicKey: {} as browser.RequestOptionsJSON });
  const credential = { id: "credential" } as Awaited<ReturnType<typeof browser.getPasskey>>;
  vi.spyOn(browser, "getPasskey").mockResolvedValue(credential);
  const finish = vi.spyOn(api, "finishPasskeyLogin").mockResolvedValue(ada);
  const onSuccess = vi.fn();
  render(<PasskeyLogin disabled={false} onBusy={vi.fn()} onSuccess={onSuccess} />);
  await userEvent.click(await screen.findByRole("button", { name: "Passkey ile giriş yap" }));
  await waitFor(() => expect(finish).toHaveBeenCalledWith(credential));
  expect(onSuccess).toHaveBeenCalledOnce();
});
