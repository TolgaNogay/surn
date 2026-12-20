import type { App, Deployment, DeploymentStatus } from "@/lib/api";
import type { Key } from "@/lib/text";

export type Tone = "good" | "bad" | "busy" | "quiet";

const busy: string[] = ["queued", "building", "starting"] satisfies DeploymentStatus[];

export const isBusy = (status: DeploymentStatus | "") => busy.includes(status);

export function deploymentStatus({ status }: Pick<Deployment, "status">): { text: Key; tone: Tone } {
  return { text: `status.${status}`, tone: isBusy(status) ? "busy" : status === "live" ? "good" : status === "failed" ? "bad" : "quiet" };
}

/** What matters most about an app: a deployment that goes on, then what visitors see. */
export function appStatus({ live, latest }: Pick<App, "live" | "latest">): { text: Key; tone: Tone } {
  if (latest && isBusy(latest)) return deploymentStatus({ status: latest });
  if (live === "running") return { text: "status.live", tone: "good" };
  if (live !== "none") return { text: `status.${live}`, tone: live === "stopped" ? "quiet" : "bad" };
  if (latest === "failed") return { text: "status.failed", tone: "bad" };
  return { text: "resource.notDeployed", tone: "quiet" };
}
