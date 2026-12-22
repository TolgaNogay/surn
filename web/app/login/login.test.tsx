import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ada, stubApi, unauthorized } from "@/test-utils";
import LoginPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

it("shows the server error, then opens the panel after a good login", async () => {
  const closed = { "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": unauthorized };
  stubApi({ ...closed, "POST /api/login": { status: 401, body: { error: "login_wrong" } } });
  render(<LoginPage />);
  await userEvent.type(await screen.findByLabelText("Kullanıcı adı veya e-posta"), "ada");
  await userEvent.type(screen.getByLabelText("Şifre"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Giriş yap" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Kullanıcı adı veya şifre yanlış.");
  expect(router.replace).not.toHaveBeenCalled();

  stubApi({ ...closed, "POST /api/login": { status: 200, body: ada } });
  await userEvent.click(screen.getByRole("button", { name: "Giriş yap" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
});

it("warns while Caps Lock is on", async () => {
  stubApi({ "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": unauthorized });
  render(<LoginPage />);
  const input = await screen.findByLabelText("Şifre");
  fireEvent.keyUp(input, { key: "A", modifierCapsLock: true });
  expect(input).toHaveAccessibleDescription("Caps Lock açık");
  fireEvent.keyUp(input, { key: "a", modifierCapsLock: false });
  expect(input).not.toHaveAccessibleDescription();
});

it("asks for the second step, then signs in with the same password", async () => {
  const closed = { "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": unauthorized };
  stubApi({ ...closed, "POST /api/login": { status: 401, body: { error: "code_needed", codeNeeded: true } } });
  render(<LoginPage />);
  await userEvent.type(await screen.findByLabelText("Kullanıcı adı veya e-posta"), "ada");
  await userEvent.type(screen.getByLabelText("Şifre"), "gizli");
  await userEvent.click(screen.getByRole("button", { name: "Giriş yap" }));
  const group = screen.getByRole("group", { name: "6 haneli kod" });
  const code = group.querySelector("input")!;
  expect(code).toHaveFocus();
  expect(code).toHaveAttribute("autocomplete", "one-time-code");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  stubApi({ ...closed, "POST /api/login": { status: 401, body: { error: "code_wrong", codeNeeded: true } } });
  await userEvent.type(code, "111111");
  await userEvent.click(screen.getByRole("button", { name: "Doğrula" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Kod yanlış veya daha önce kullanıldı.");

  const fetchMock = stubApi({ ...closed, "POST /api/login": { status: 200, body: ada } });
  await userEvent.click(screen.getByRole("button", { name: "Yedek kod kullan" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Yedek kod"), "ABCD-EFGH");
  await userEvent.click(screen.getByRole("button", { name: "Doğrula" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ login: "ada", password: "gizli", code: "ABCDEFGH" });
});

it("goes back from the second step with an empty password", async () => {
  stubApi({
    "GET /api/setup": { status: 200, body: { needed: false } },
    "GET /api/me": unauthorized,
    "POST /api/login": { status: 401, body: { error: "code_needed", codeNeeded: true } },
  });
  render(<LoginPage />);
  await userEvent.type(await screen.findByLabelText("Kullanıcı adı veya e-posta"), "ada");
  await userEvent.type(screen.getByLabelText("Şifre"), "gizli{Enter}");
  await userEvent.click(await screen.findByRole("button", { name: "Geri dön" }));
  expect(screen.getByLabelText("Kullanıcı adı veya e-posta")).toHaveValue("ada");
  expect(screen.getByLabelText("Şifre")).toHaveValue("");
});

it("renders enabled social providers returned by the server", async () => {
  stubApi({
    "GET /api/setup": { status: 200, body: { needed: false } },
    "GET /api/me": unauthorized,
    "GET /api/auth/providers": {
      status: 200,
      body: {
        disablePasswordOnOAuth: false,
        providers: [
          { provider: "github", label: "GitHub", buttonLabel: "" },
          { provider: "oidc", label: "OpenID Connect", buttonLabel: "Şirket SSO" },
        ],
      },
    },
  });
  render(<LoginPage />);
  expect(await screen.findByRole("link", { name: "GitHub ile devam et" })).toHaveAttribute("href", "/auth/github");
  expect(screen.getByRole("link", { name: "Şirket SSO" })).toHaveAttribute("href", "/auth/oidc");
});
