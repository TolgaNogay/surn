import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { Projects } from "./projects";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
beforeEach(() => router.push.mockClear());

const project = (id: number, name: string, resources = 0) => ({
  id, name, description: "", createdAt: id, resources, environments: [{ id: id * 10, name: "production" }],
});
const list = [project(1, "Şirket", 2), project(2, "Blog"), project(3, "Çiçekçi")];
const names = () => screen.getAllByRole("listitem").map((card) => within(card).getAllByRole("link")[0].textContent);

it("creates the first project and opens it", async () => {
  stubApi({ "GET /api/projects": { status: 200, body: [] }, "POST /api/projects": { status: 422, body: { error: "x", fields: { name: "name_taken" } } } });
  render(<Projects />);
  expect(await screen.findByText("Henüz projen yok.")).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole("button", { name: "Yeni Proje" })[0]);
  expect(await screen.findByRole("dialog", { name: "Yeni Proje" })).toHaveAccessibleDescription(/production ortamı hazır gelir/);
  await waitFor(() => expect(screen.getByLabelText("Proje adı")).toHaveFocus());
  await userEvent.keyboard("Blog");
  await userEvent.click(screen.getByRole("button", { name: "Oluştur" }));
  await waitFor(() => expect(screen.getByLabelText("Proje adı")).toHaveAccessibleDescription("Bu ad zaten kullanılıyor."));

  const fetchMock = stubApi({ "POST /api/projects": { status: 201, body: project(2, "Blog") } });
  await userEvent.click(screen.getByRole("button", { name: "Oluştur" }));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/project?env=20"));
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ name: "Blog", description: "" });
});

it("lists, searches and sorts", async () => {
  stubApi({ "GET /api/projects": { status: 200, body: list } });
  render(<Projects />);
  await screen.findByText("Şirket");
  expect(names()).toEqual(["Blog", "Çiçekçi", "Şirket"]);
  const card = screen.getAllByRole("listitem")[2];
  expect(card).toHaveTextContent("1 ortam · 2 kaynak");
  expect(within(card).getByRole("link", { name: "Şirket" })).toHaveAttribute("href", "/project?env=10");
  expect(within(card).getByRole("link", { name: "Şirket: yeni kaynak" })).toHaveAttribute("href", "/project?env=10&new=1");

  await userEvent.click(screen.getByRole("button", { name: "Sırala: Ada göre" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "En yeni önce" }));
  expect(names()).toEqual(["Çiçekçi", "Blog", "Şirket"]);
  await userEvent.type(screen.getByRole("searchbox", { name: "Proje ara" }), "cicek");
  expect(names()).toEqual(["Çiçekçi"]);
  await userEvent.type(screen.getByRole("searchbox", { name: "Proje ara" }), "xx");
  expect(screen.getByText("Aramana uyan proje yok.")).toBeInTheDocument();
});

it("asks before deleting, and says why it cannot", async () => {
  const fetchMock = stubApi({
    "GET /api/projects": { status: 200, body: list },
    "DELETE /api/projects/1": { status: 422, body: { error: "form_invalid", fields: { password: "password_wrong" } } },
  });
  render(<Projects />);
  await userEvent.click(await screen.findByRole("button", { name: "Şirket: ayarlar" }));
  expect(await screen.findByLabelText("Proje adı")).toHaveValue("Şirket");
  await userEvent.click(screen.getByRole("button", { name: "Projeyi sil" }));
  expect(fetchMock).toHaveBeenCalledTimes(1);

  expect(await screen.findByText(/projesini silmek istediğinize emin misiniz/)).toBeInTheDocument();
  const submit = screen.getByRole("button", { name: "Projeyi kalıcı olarak sil" });
  expect(submit).toBeDisabled();

  const nameInput = screen.getByLabelText("Onaylamak için proje adını yazın (Şirket)");
  const passwordInput = screen.getByLabelText("Şifre");
  await userEvent.type(nameInput, "Yanlis");
  await userEvent.type(passwordInput, "Istanbul2026!");
  expect(submit).toBeDisabled();

  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "Şirket");
  expect(submit).toBeEnabled();

  await userEvent.click(submit);
  await waitFor(() => expect(passwordInput).toHaveAccessibleDescription("Şifre yanlış."));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({ password: "Istanbul2026!" });

  const retryMock = stubApi({
    "DELETE /api/projects/1": { status: 409, body: { error: "not_empty" } },
  });
  await userEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("Önce içindeki kaynakları sil.");
  expect(JSON.parse(String(retryMock.mock.calls[0][1]?.body))).toEqual({ password: "Istanbul2026!" });
});

it("shows an error with a way to retry", async () => {
  stubApi({});
  render(<Projects />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sunucuya ulaşılamıyor");
  stubApi({ "GET /api/projects": { status: 200, body: list } });
  await userEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
  expect(await screen.findByText("Blog")).toBeInTheDocument();
});
