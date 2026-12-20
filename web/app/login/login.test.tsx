import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ada, stubApi, unauthorized } from "@/test-utils";
import LoginPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

it("shows the server error, then opens the panel after a good login", async () => {
  const closed = { "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": unauthorized };
  stubApi({ ...closed, "POST /api/login": { status: 401, body: { error: "Kullanıcı adı veya şifre yanlış." } } });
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
