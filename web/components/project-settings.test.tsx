import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { ProjectSettings } from "./project-settings";

const nav = vi.hoisted(() => ({ push: vi.fn(), id: "1" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(`id=${nav.id}`),
}));
beforeEach(() => {
  nav.push.mockClear();
  nav.id = "1";
});

it("updates project details, manages icon, and confirms deletion when empty", async () => {
  let projects = [
    {
      id: 1,
      name: "My first project",
      description: "",
      icon: "abc123",
      createdAt: 1,
      environments: [{ id: 10, name: "production" }],
      resources: 1,
    },
    {
      id: 2,
      name: "Empty project",
      description: "Old desc",
      icon: "",
      createdAt: 2,
      environments: [{ id: 20, name: "production" }],
      resources: 0,
    },
  ];

  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "GET /api/projects") {
      return new Response(JSON.stringify(projects), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "PUT /api/projects/1") {
      const body = JSON.parse(String(init?.body));
      projects = projects.map((p) => (p.id === 1 ? { ...p, name: body.name, description: body.description } : p));
      return new Response(null, { status: 204 });
    }
    if (key === "DELETE /api/projects/1/icon") {
      projects = projects.map((p) => (p.id === 1 ? { ...p, icon: "" } : p));
      return new Response(null, { status: 204 });
    }
    if (key === "DELETE /api/projects/2") {
      return new Response(null, { status: 204 });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  const first = render(<ProjectSettings />);
  expect(await screen.findByDisplayValue("My first project")).toBeInTheDocument();
  expect(screen.getByText("Kalıcı olarak silmeden önce projedeki tüm uygulamaları kaldırın.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Projeyi sil" })).toBeDisabled();

  await userEvent.click(screen.getByRole("button", { name: "Kaldır" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/projects/1/icon" && init?.method === "DELETE")).toHaveLength(1),
  );

  const desc = screen.getByLabelText("Açıklama (isteğe bağlı)");
  await userEvent.type(desc, "Main production stack");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/projects/1" && init?.method === "PUT")).toHaveLength(1),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");
  first.unmount();

  nav.id = "2";
  render(<ProjectSettings />);
  const delBtn = await screen.findByRole("button", { name: "Projeyi sil" });
  expect(delBtn).toBeEnabled();
  await userEvent.click(delBtn);

  await userEvent.type(await screen.findByLabelText("Onaylamak için proje adını yazın (Empty project)"), "Empty project");
  await userEvent.type(screen.getByLabelText("Şifre"), "Secret123!");
  await userEvent.click(screen.getByRole("button", { name: "Projeyi kalıcı olarak sil" }));
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/projects"));
});
