import { execFile, spawn } from "node:child_process";
import { createConnection } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connect } from "../../lib/db.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));
const dbPort = "55434";
const appPort = 3100;
export const daymarkUrl = `http://127.0.0.1:${appPort}`;
const env = { ...process.env, DAYMARK_DB_HOST: "127.0.0.1", DAYMARK_DB_PORT: dbPort, NEXT_TELEMETRY_DISABLED: "1" };
const shutdown = new AbortController();
const commandOptions = { cwd: root, env, timeout: 120_000, signal: shutdown.signal };
const next = "node_modules/next/dist/bin/next";
const compose = ["compose", "--project-name", "daymark-presenter", "--file", "ops/dashboard/compose.yaml"];
let child;
let status = { state: "idle", message: "Daymark is ready to start." };

function portInUse() {
  return new Promise(resolve => {
    const socket = createConnection({ host: "127.0.0.1", port: appPort });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", (e) => resolve(e.code !== "ECONNREFUSED"));
    socket.setTimeout(800, () => { socket.destroy(); resolve(true); });
  });
}

async function prepareDb() {
  await run("docker", [...compose, "up", "-d", "--wait", "db"], commandOptions);
  // The dashboard is the only owner of this disposable DB. Seed each new
  // container once, so clicking Start again preserves the rehearsed state.
  const sql = connect("demo", env);
  try {
    const [{ initialized }] = await sql`SELECT to_regclass('public.tasks') IS NOT NULL AS initialized`;
    if (!initialized) await run(process.execPath, ["scripts/reset.mjs", "demo"], commandOptions);
  } finally {
    await sql.end();
  }
}

export function daymarkStatus() {
  return status;
}

export async function startDaymark() {
  if (["starting", "ready"].includes(status.state)) return;
  status = { state: "starting", message: "Starting the local Daymark database…" };
  try {
    if (await portInUse()) throw new Error("port in use");
  } catch {
    status = { state: "failed", message: `Port ${appPort} is in use. Stop that service, then try again.` };
    return;
  }
  try {
    await prepareDb();
  } catch {
    status = { state: "failed", message: "The demo database could not start. Check Docker and port 55434, then retry." };
    return;
  }
  try {
    status = { state: "starting", message: "Building Daymark…" };
    await run(process.execPath, [next, "build"], { ...commandOptions, maxBuffer: 1_000_000 });
    if (shutdown.signal.aborted) return;
    status = { state: "starting", message: "Waiting for the Daymark app…" };
    const started = spawn(process.execPath, [
      next, "start", "--hostname", "127.0.0.1", "--port", String(appPort),
    ], { cwd: root, env, stdio: ["ignore", "inherit", "inherit"], detached: true });
    child = started;
    started.once("error", () => {
      if (child !== started) return;
      child = undefined;
      status = { state: "failed", message: "Daymark failed to launch. Run npm ci and check the terminal, then retry." };
    });
    started.once("exit", () => {
      if (child !== started) return;
      child = undefined;
      status = status.state === "starting"
        ? { state: "failed", message: "Daymark stopped during startup. Check the terminal and retry." }
        : { state: "idle", message: "Daymark has stopped." };
    });
    for (let attempt = 0; attempt < 36; attempt++) {
      if (child !== started) return;
      try {
        const response = await fetch(daymarkUrl, { signal: AbortSignal.timeout(2500) });
        if (response.ok && (await response.text()).includes("My tasks") && child === started) {
          status = { state: "ready", message: "Daymark is running.", url: daymarkUrl };
          return;
        }
      } catch {
        // The first request compiles the Next.js route.
      }
      await delay(1000);
    }
    throw new Error("health check timed out");
  } catch (error) {
    if (shutdown.signal.aborted) return;
    console.error("Daymark startup:", String(error.stderr ?? error.message).slice(-3000));
    stopDaymark();
    status = { state: "failed", message: "Daymark could not build or start. Check the terminal, then retry." };
  }
}

export function shutdownDaymark() {
  shutdown.abort();
  stopDaymark();
}

function stopDaymark() {
  if (child?.pid) {
    const pid = child.pid;
    child = undefined;
    try { process.kill(-pid, "SIGTERM"); } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
}
