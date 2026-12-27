import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { TwoFactor } from "./two-factor";

const status = (enabled: boolean, recoveryCodes: number) => ({ status: 200, body: { enabled, recoveryCodes } });
const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const setup = { status: 200, body: { secret, uri: `otpauth://totp/Surn:ada?secret=${secret}&issuer=Surn` } };

it("turns on after a right code and shows the recovery codes once", async () => {
  const replies = { "GET /api/2fa": status(false, 0), "POST /api/2fa/setup": setup };
  stubApi({
    ...replies,
    "POST /api/2fa/enable": { status: 422, body: { error: "app_code_wrong", fields: { code: "app_code_wrong" } } },
  });
  render(<TwoFactor />);
  await userEvent.click(await screen.findByRole("button", { name: "Aç" }));
  expect(await screen.findByRole("img", { name: "QR kod" })).toBeInTheDocument();
  expect(screen.getByText(/JBSW Y3DP/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Uygulamadaki 6 haneli kod"), "123456");
  await userEvent.type(screen.getByLabelText("Şifren"), "gizli");
  await userEvent.click(screen.getByRole("button", { name: "Doğrula ve aç" }));
  await waitFor(() => expect(screen.getByLabelText("Uygulamadaki 6 haneli kod")).toHaveAccessibleDescription(/^Kod yanlış\. Uygulamadaki/));

  const fetchMock = stubApi({
    ...replies,
    "POST /api/2fa/enable": { status: 200, body: { recoveryCodes: ["AAAA-BBBB", "CCCC-DDDD"] } },
  });
  await userEvent.click(screen.getByRole("button", { name: "Doğrula ve aç" }));
  expect(await screen.findByText("AAAA-BBBB")).toBeInTheDocument();
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ secret, password: "gizli", code: "123456" });

  await userEvent.click(screen.getByRole("button", { name: "Kaydettim" }));
  expect(screen.getByText("Açık")).toBeInTheDocument();
  expect(screen.getByText("2 yedek kodun kaldı.")).toBeInTheDocument();
  expect(screen.queryByText("AAAA-BBBB")).not.toBeInTheDocument();
});

it("says so when the codes cannot be copied", async () => {
  stubApi({
    "GET /api/2fa": status(false, 0),
    "POST /api/2fa/setup": setup,
    "POST /api/2fa/enable": { status: 200, body: { recoveryCodes: ["AAAA-BBBB", "CCCC-DDDD"] } },
  });
  const user = userEvent.setup();
  render(<TwoFactor />);
  await user.click(await screen.findByRole("button", { name: "Aç" }));
  await user.type(await screen.findByLabelText("Uygulamadaki 6 haneli kod"), "123456");
  await user.type(screen.getByLabelText("Şifren"), "gizli{Enter}");
  Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
  const write = vi.spyOn(navigator.clipboard, "writeText");
  await user.click(await screen.findByRole("button", { name: "Kopyala" }));
  expect(write).toHaveBeenCalledWith("AAAA-BBBB\nCCCC-DDDD");
  expect(await screen.findByRole("button", { name: "Kopyalandı" })).toBeInTheDocument();
  write.mockRejectedValue(new Error("no permission"));
  await user.click(screen.getByRole("button", { name: "Kopyalandı" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Kopyalanamadı");
});

it("turns off with the password and a code", async () => {
  const fetchMock = stubApi({ "GET /api/2fa": status(true, 1), "POST /api/2fa/disable": { status: 204 } });
  render(<TwoFactor />);
  expect(await screen.findByText("1 yedek kodun kaldı.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Kapat" }));
  await userEvent.type(screen.getByLabelText("Şifren"), "gizli");
  await userEvent.type(screen.getByLabelText("6 haneli kod veya yedek kod"), "123456");
  await userEvent.click(screen.getByRole("button", { name: "Doğrulamayı kapat" }));
  expect(await screen.findByRole("button", { name: "Aç" })).toBeInTheDocument();
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ password: "gizli", code: "123456" });
});

it("shows an error when the state cannot be read", async () => {
  stubApi({});
  render(<TwoFactor />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sunucuya ulaşılamıyor");
});
