import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ada, stubApi } from "@/test-utils";
import RegisterPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => router.replace.mockClear());

const needed = { "GET /api/setup": { status: 200, body: { needed: true } } };
const password = "Kloudera2026!";

async function fill(values: { password?: string; confirm?: string } = {}) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Ad soyad"), "Ada Lovelace");
  await user.type(screen.getByLabelText("Kullanıcı adı"), "ada");
  await user.type(screen.getByLabelText("E-posta"), "ada@example.com");
  await user.type(screen.getByLabelText("Şifre"), values.password ?? password);
  await user.type(screen.getByLabelText("Şifre tekrar"), values.confirm ?? password);
  await user.click(screen.getByRole("button", { name: "Hesabı oluştur" }));
}

it("register without code shows the setup-link help and no form", async () => {
  stubApi(needed);
  render(<RegisterPage />);
  expect(await screen.findByText("kloudera setup-link")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Hesabı oluştur" })).not.toBeInTheDocument();
});

it("sends the code and the form, then opens the panel", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  const fetchMock = stubApi({ ...needed, "POST /api/register": { status: 201, body: ada } });
  render(<RegisterPage />);
  await fill();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
  const call = fetchMock.mock.calls.find(([path]) => path === "/api/register")!;
  expect(JSON.parse(call[1]!.body as string)).toEqual({
    code: "abc", ...ada, password, passwordConfirm: password,
  });
});

it("register shows a server field error under its field and keeps the typed values", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  stubApi({
    ...needed,
    "POST /api/register": {
      status: 422,
      body: { error: "Formdaki hataları düzelt.", fields: { username: "Bu ad olmaz" } },
    },
  });
  render(<RegisterPage />);
  await fill();
  const username = screen.getByLabelText("Kullanıcı adı");
  await waitFor(() => expect(username).toHaveAccessibleDescription("Bu ad olmaz"));
  expect(username).toBeInvalid();
  expect(username).toHaveValue("ada");
  expect(screen.getByLabelText("Şifre")).toHaveValue(password);
});

it("marks the password rules while typing", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  stubApi(needed);
  render(<RegisterPage />);
  await userEvent.type(await screen.findByLabelText("Şifre"), "kloudera2026");
  expect(screen.getByText("En az 12 karakter").closest("li")).toHaveAttribute("data-met", "true");
  expect(screen.getByText("Büyük harf").closest("li")).toHaveAttribute("data-met", "false");
  expect(screen.getByText("Özel işaret").closest("li")).toHaveAttribute("data-met", "false");
});

it("does not send a weak or mismatched password", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  const fetchMock = stubApi(needed);
  render(<RegisterPage />);
  await fill({ password: "zayif", confirm: "baska" });
  expect(screen.getByLabelText("Şifre")).toBeInvalid();
  expect(screen.getByLabelText("Şifre tekrar")).toHaveAccessibleDescription("Şifreler aynı değil");
  expect(fetchMock.mock.calls.some(([path]) => path === "/api/register")).toBe(false);
});

it("explains how to get a new link when the code is rejected", async () => {
  window.history.replaceState(null, "", "/register?code=old");
  stubApi({ ...needed, "POST /api/register": { status: 403, body: { error: "Kayıt linki geçersiz." } } });
  render(<RegisterPage />);
  await fill();
  expect(await screen.findByText("kloudera setup-link")).toBeInTheDocument();
  expect(screen.getByText("Kayıt linki geçersiz.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Hesabı oluştur" })).not.toBeInTheDocument();
});

it("goes to login when registration has closed meanwhile", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  stubApi({ ...needed, "POST /api/register": { status: 409, body: { error: "Kayıt kapalı." } } });
  render(<RegisterPage />);
  await fill();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
});
