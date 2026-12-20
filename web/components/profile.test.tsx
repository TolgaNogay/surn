import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AccountMenu } from "@/components/account-menu";
import { SessionGate } from "@/components/session-gate";
import { squarePhoto } from "@/lib/photo";
import { ada, stubApi } from "@/test-utils";
import { Profile } from "./profile";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/photo", () => ({ squarePhoto: vi.fn() }));

const photo = "/api/avatar?v=1";
const replies = {
  "GET /api/setup": { status: 200, body: { needed: false } },
  "GET /api/me": { status: 200, body: ada },
  "PUT /api/avatar": { status: 200, body: { ...ada, avatar: photo } },
  "DELETE /api/avatar": { status: 200, body: ada },
};
const pictures = () => [...document.querySelectorAll("img")].map((img) => img.getAttribute("src"));

async function open() {
  const fetchMock = stubApi(replies);
  render(
    <SessionGate page="home">
      <AccountMenu />
      <Profile />
    </SessionGate>,
  );
  return { fetchMock, input: await screen.findByLabelText("Fotoğraf seç") };
}

it("shows the new photo everywhere at once, and the initials after removing it", async () => {
  const small = new Blob(["small"], { type: "image/jpeg" });
  vi.mocked(squarePhoto).mockResolvedValue(small);
  const { fetchMock, input } = await open();
  expect(screen.getAllByText("AL")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Kaldır" })).not.toBeInTheDocument();
  await userEvent.upload(input, new File(["big"], "ben.png", { type: "image/png" }));
  await waitFor(() => expect(pictures()).toEqual([photo, photo]));
  expect(fetchMock.mock.calls.at(-1)?.[1]?.body).toBe(small);
  await userEvent.click(screen.getByRole("button", { name: "Kaldır" }));
  await waitFor(() => expect(pictures()).toEqual([]));
});

it("says so when the file is not a picture", async () => {
  vi.mocked(squarePhoto).mockRejectedValue(new Error("cannot decode"));
  const { input } = await open();
  fireEvent.change(input, { target: { files: [new File(["x"], "x.txt")] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Bu dosya açılamadı. JPG veya PNG dene.");
});
