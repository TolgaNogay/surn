import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AppTags } from "./app-tags";
import { api, type TagItem } from "@/lib/api";
import { stubApi } from "@/test-utils";

vi.mock("@/components/app", () => ({ useApp: () => ({ app: { id: 1 } }) }));
const tags: TagItem[] = [{ id: 2, name: "production", color: "emerald", createdAt: 1, resources: [] }, { id: 3, name: "backend", color: "blue", createdAt: 1, resources: [] }];
it("changes only the open application's selected tags", async () => {
  stubApi({ "GET /api/apps/1/tags": { status: 200, body: { tags, selected: [2] } } });
  const save = vi.spyOn(api, "setAppTags").mockResolvedValue(undefined);
  render(<AppTags />);
  expect(await screen.findByRole("checkbox", { name: "production" })).toBeChecked();
  await userEvent.click(screen.getByRole("checkbox", { name: "production" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "backend" }));
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(1, [3]));
});

it("creates a new tag and selects it for saving", async () => {
  const created: TagItem = { id: 4, name: "new-tag", color: "slate", createdAt: 1, resources: [] };
  vi.spyOn(api, "appTags").mockResolvedValueOnce({ tags, selected: [] }).mockResolvedValue({ tags: [...tags, created], selected: [] });
  const create = vi.spyOn(api, "createTag").mockResolvedValue(created);
  render(<AppTags />);
  await userEvent.click(await screen.findByRole("button", { name: "Etiket Oluştur" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.type(within(dialog).getByLabelText("Ad"), "new-tag");
  await userEvent.click(within(dialog).getByRole("button", { name: "Etiket Oluştur" }));
  await waitFor(() => expect(create).toHaveBeenCalledWith("new-tag", "slate"));
  expect(await screen.findByRole("checkbox", { name: "new-tag" })).toBeChecked();
  expect(screen.getByRole("button", { name: "Kaydet" })).toBeEnabled();
});
