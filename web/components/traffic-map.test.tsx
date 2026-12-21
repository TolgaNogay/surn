import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { stubApi } from "@/test-utils";
import { TrafficMap } from "./traffic-map";

it("renders the live world map and filters inbound and outbound traffic", async () => {
  stubApi({
    "GET /api/monitoring/traffic": {
      status: 200,
      body: {
        timestamp: 1730000000,
        origin: { ip: "185.10.10.10", country: "Turkey", countryCode: "TR", city: "Istanbul", isp: "TestNet", lat: 41.01, lon: 28.97, known: true },
        inboundCount: 3,
        outboundCount: 1,
        localCount: 0,
        peers: [
          {
            ip: "140.82.121.4",
            scope: "public",
            direction: "outbound",
            connections: 1,
            ports: [443],
            country: "United States",
            countryCode: "US",
            city: "Ashburn",
            isp: "GitHub, Inc.",
            lat: 39.04,
            lon: -77.48,
            geoKnown: true,
          },
          {
            ip: "88.198.10.2",
            scope: "public",
            direction: "inbound",
            connections: 3,
            ports: [443],
            country: "Germany",
            countryCode: "DE",
            city: "Frankfurt",
            isp: "Hetzner",
            lat: 50.11,
            lon: 8.68,
            geoKnown: true,
          },
        ],
      },
    },
  });

  render(<TrafficMap paused={true} intervalMs={10000} />);
  expect(await screen.findByRole("img", { name: "Canlı Ağ Haritası" })).toBeInTheDocument();
  expect(screen.getAllByText("140.82.121.4").length).toBeGreaterThan(0);
  expect(screen.getByText("88.198.10.2")).toBeInTheDocument();

  await userEvent.type(screen.getByRole("searchbox", { name: /IP, ülke, kurum/ }), "GitHub");
  expect(screen.getAllByText("140.82.121.4").length).toBeGreaterThan(0);
  expect(screen.queryByText("88.198.10.2")).not.toBeInTheDocument();
});
