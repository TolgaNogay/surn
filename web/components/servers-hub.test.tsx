import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { stubApi } from "@/test-utils";
import { ServersHub } from "./servers-hub";

it("lists servers and adds a new remote server through the wizard", async () => {
  const fetchMock = stubApi({
    "GET /api/servers/nodes": {
      status: 200,
      body: [
        {
          id: 0,
          isLocal: true,
          name: "localhost",
          description: "This is the server where Surn is running on.",
          provider: "local",
          hasAddress: true,
          sshKeyId: 0,
          sshUser: "root",
          sshPort: 22,
          timeoutSec: 10,
          timezone: "UTC",
          wildcardDomain: "",
          imageScanning: false,
          reachable: true,
          dockerReady: true,
          resources: 4,
          lastValidatedAt: 1730000000,
          updatedAt: 1730000000,
        },
      ],
    },
    "GET /api/ssh-keys": { status: 200, body: [] },
    "POST /api/servers/nodes": { status: 201, body: { id: 1, name: "eu-worker" } },
  });

  render(<ServersHub />);
  expect(await screen.findByText("localhost")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Yeni sunucu" }));
  expect(screen.getByText("Hetzner")).toBeInTheDocument();
  expect(screen.queryByText("Vultr")).not.toBeInTheDocument();
  expect(screen.getByText("DigitalOcean")).toBeInTheDocument();
  expect(screen.getByText("Hostinger")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /IP adresi veya domain/ }));
  await userEvent.type(await screen.findByLabelText("IP adresi veya domain"), "203.0.113.55");
  await userEvent.click(screen.getByRole("button", { name: /Devam et/ }));

  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/servers/nodes" && init?.method === "POST");
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      provider: "manual",
      address: "203.0.113.55",
      sshUser: "root",
      sshPort: 22,
    });
  });
});
