import { expect, it } from "vitest";
import { appStatus } from "./status";

it.each([
  ["none", "", "resource.notDeployed"],
  ["none", "queued", "status.queued"],
  ["none", "failed", "status.failed"],
  ["none", "cancelled", "resource.notDeployed"],
  ["running", "live", "status.live"],
  ["running", "building", "status.building"],
  ["running", "failed", "status.live"], // the old version still answers
  ["stopped", "live", "status.stopped"],
  ["unknown", "live", "status.unknown"],
] as const)("an app that is %s with the newest deployment %j shows %s", (live, latest, text) => {
  expect(appStatus({ live, latest }).text).toBe(text);
});
