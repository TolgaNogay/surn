// Runs the Go server and the Next.js dev server together. Next.js reloads the
// panel by itself; this script rebuilds and restarts the server when Go code changes.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, watch } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const temp = mkdtempSync(join(tmpdir(), "kloudera-dev-"));
const binary = join(temp, "kloudera");
const env = {
  ...process.env,
  KLOUDERA_ADDR: process.env.KLOUDERA_ADDR || "127.0.0.1:8000", // next.config.ts forwards /api here
  KLOUDERA_URL: "http://localhost:3000",
  KLOUDERA_DATA_DIR: process.env.KLOUDERA_DATA_DIR || join(homedir(), ".kloudera"),
};

// Detached children get their own process group, so each can be stopped as a whole.
const run = (command, args, cwd = root) => spawn(command, args, { cwd, env, stdio: "inherit", detached: true });
const exited = (child) => new Promise((resolve) => child.once("exit", resolve));

let server, panel;
let stopping = false;

async function kill(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = exited(child);
  process.kill(-child.pid, "SIGTERM");
  await done;
}

async function stop(code) {
  if (stopping) return;
  stopping = true;
  await Promise.all([kill(server), kill(panel)]);
  rmSync(temp, { recursive: true, force: true });
  process.exit(code);
}

async function restart() {
  if ((await exited(run("go", ["build", "-o", binary, "./cmd/kloudera"]))) !== 0) return false; // the old one keeps running
  const old = server;
  server = undefined;
  await kill(old);
  if (stopping) return false;
  const current = (server = run(binary, ["serve"]));
  current.once("exit", (code) => {
    if (server === current) stop(code ?? 1); // it stopped by itself, for example because the port is taken
  });
  return true;
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (!(await restart())) await stop(1);
panel = run("npm", ["run", "dev"], join(root, "web"));
panel.once("exit", (code) => stop(code ?? 1));

// Editors save in bursts, so wait for a quiet moment and never build twice at once.
let timer;
let queue = Promise.resolve();
for (const dir of ["cmd", "internal"]) {
  watch(join(root, dir), { recursive: true }, (_, file) => {
    if (!/\.(go|sql)$/.test(file ?? "") || file.endsWith("_test.go")) return;
    clearTimeout(timer);
    timer = setTimeout(() => (queue = queue.then(() => stopping || restart())), 200);
  });
}
