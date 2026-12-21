import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { TeamGeneralPage, TeamMembersPage } from "./team";

vi.mock("next/navigation", () => ({ usePathname: () => "/team" }));

const overview = {
  team: {
    name: "Root Team",
    description: "The root team",
    avatar: "",
    mcpEnabled: true,
    buildFallback: "deployment",
    twoFactorPolicy: "optional",
    scanNewServers: false,
    scanBlockPolicy: "default",
    scanFailPolicy: "default",
    scanCountMedium: "default",
    updatedAt: 1730000000,
  },
  members: [{ id: 0, name: "Tolga Nogay", email: "tolga@example.com", role: "owner", twoFactor: true, isOwner: true, createdAt: 1730000000 }],
  invites: [],
  emailConfigured: false,
};

it("renders team general settings and saves updates", async () => {
  const fetchMock = stubApi({
    "GET /api/team": { status: 200, body: overview },
    "PUT /api/team": { status: 200, body: { ...overview.team, name: "Core Team" } },
  });
  render(<TeamGeneralPage />);
  const nameInput = await screen.findByLabelText("Ad");
  expect(nameInput).toHaveValue("Root Team");
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "Core Team");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/team" && init?.method === "PUT");
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ name: "Core Team" });
  });
});

it("lists members and generates an invite link", async () => {
  const fetchMock = stubApi({
    "GET /api/team": { status: 200, body: overview },
    "POST /api/team/invites": {
      status: 201,
      body: { id: 1, email: "ali@example.com", role: "member", scopes: "team:read", token: "tok123", createdAt: 1, expiresAt: 2 },
    },
  });
  render(<TeamMembersPage />);
  expect(await screen.findByText("Tolga Nogay")).toBeInTheDocument();
  expect(screen.getByText("E-posta gönderimi yapılandırılmadı")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("E-posta"), "ali@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Bağlantı oluştur" }));
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/team/invites" && init?.method === "POST");
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ email: "ali@example.com", role: "member" });
  });
});
