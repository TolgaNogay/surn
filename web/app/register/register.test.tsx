import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ada, stubApi } from "@/test-utils";
import RegisterPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => router.replace.mockClear());

const needed = { "GET /api/setup": { status: 200, body: { needed: true } } };
const password = "Istanbul2026!";

async function fill(values: { password?: string; confirm?: string } = {}) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Ad soyad"), "Ada Lovelace");
  await user.clear(screen.getByLabelText("Kullanıcı adı"));
  await user.type(screen.getByLabelText("Kullanıcı adı"), "ada");
  await user.type(screen.getByLabelText("E-posta"), "ada@example.com");
  await user.type(screen.getByLabelText("Şifre"), values.password ?? password);
  await user.type(screen.getByLabelText("Şifre tekrar"), values.confirm ?? password);
  await user.click(screen.getByRole("button", { name: "Hesabı oluştur" }));
}

it("register without code shows the setup-link help and no form", async () => {
  stubApi(needed);
  render(<RegisterPage />);
  expect(await screen.findByText("surn setup-link")).toBeInTheDocument();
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
    code: "abc", fullName: ada.fullName, username: ada.username, email: ada.email, password, passwordConfirm: password,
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

it("says what the password still needs while typing", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  stubApi(needed);
  render(<RegisterPage />);
  const input = await screen.findByLabelText("Şifre");
  await userEvent.type(input, "istanbul2026");
  expect(input).toHaveAccessibleDescription("Eksik: büyük harf, özel işaret");
  await userEvent.type(input, "K!");
  expect(input).toHaveAccessibleDescription("Şifre uygun");
  const confirm = screen.getByLabelText("Şifre tekrar");
  await userEvent.type(confirm, "istanbul2026K");
  expect(confirm).toHaveAccessibleDescription("Şifreler henüz aynı değil");
  await userEvent.type(confirm, "!");
  expect(confirm).toHaveAccessibleDescription("Şifreler aynı");
});

it("suggests a username from the name until the user types one", async () => {
  window.history.replaceState(null, "", "/register?code=abc");
  stubApi(needed);
  render(<RegisterPage />);
  const name = await screen.findByLabelText("Ad soyad");
  const username = screen.getByLabelText("Kullanıcı adı");
  await userEvent.type(name, "Şükrü Çağlı");
  expect(username).toHaveValue("sukru");
  await userEvent.clear(username);
  await userEvent.type(username, "patron");
  await userEvent.type(name, " Bey");
  expect(username).toHaveValue("patron");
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
  expect(await screen.findByText("surn setup-link")).toBeInTheDocument();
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
