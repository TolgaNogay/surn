import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { ada, stubApi, unauthorized } from "@/test-utils";
import { SessionGate } from "./session-gate";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => router.replace.mockClear());

const setup = (needed: boolean) => ({ status: 200, body: { needed } });

it("redirects to /register when setup is needed", async () => {
  stubApi({ "GET /api/setup": setup(true) });
  render(<SessionGate page="home">gizli</SessionGate>);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/register"));
  expect(screen.queryByText("gizli")).not.toBeInTheDocument();
});

it("redirects to /login on 401", async () => {
  stubApi({ "GET /api/setup": setup(false), "GET /api/me": unauthorized });
  render(<SessionGate page="home">gizli</SessionGate>);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
  expect(screen.queryByText("gizli")).not.toBeInTheDocument();
});

it("redirects /register to /login once setup is done", async () => {
  stubApi({ "GET /api/setup": setup(false), "GET /api/me": unauthorized });
  render(<SessionGate page="register">form</SessionGate>);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
});

it("redirects /login to the panel when there is a session", async () => {
  stubApi({ "GET /api/setup": setup(false), "GET /api/me": { status: 200, body: ada } });
  render(<SessionGate page="login">form</SessionGate>);
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
});

it("goes to /login when a later request answers 401", async () => {
  stubApi({
    "GET /api/setup": setup(false),
    "GET /api/me": { status: 200, body: ada },
    "POST /api/logout": unauthorized,
  });
  render(<SessionGate page="home">panel</SessionGate>);
  await screen.findByText("panel");
  expect(router.replace).not.toHaveBeenCalled();
  await act(() => api.logout().catch(() => {}));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
});

it("shows retry when the server is unreachable", async () => {
  stubApi({});
  render(<SessionGate page="home">panel</SessionGate>);
  expect(await screen.findByText("Sunucuya ulaşılamıyor")).toBeInTheDocument();
  stubApi({ "GET /api/setup": setup(false), "GET /api/me": { status: 200, body: ada } });
  await userEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
  expect(await screen.findByText("panel")).toBeInTheDocument();
});

it("shows the server's own message when it answers with an error", async () => {
  stubApi({ "GET /api/setup": { status: 500, body: { error: "internal" } } });
  render(<SessionGate page="home">panel</SessionGate>);
  expect(await screen.findByText("Sunucuda bir hata oluştu.")).toBeInTheDocument();
  expect(screen.queryByText("Sunucuya ulaşılamıyor")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tekrar dene" })).toBeInTheDocument();
});
