import { spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import "./reset.mjs";

const server = spawn("node_modules/.bin/next", ["start", "--hostname", "127.0.0.1"], { stdio: "inherit" });
const stop = () => server.kill("SIGTERM");
process.once("SIGTERM", stop);
const timer = setTimeout(stop, 15 * 60_000);
server.once("exit", (code) => {
  clearTimeout(timer);
  if (code) process.exitCode = code;
});
let ready = false;
for (let attempt = 0; attempt < 30 && server.exitCode === null; attempt++) {
  const response = await fetch("http://127.0.0.1:3000/", { signal: AbortSignal.timeout(3000) }).catch(
    () => null,
  );
  if (response?.ok && (await response.text()).includes("Draft release notes")) {
    ready = true;
    console.log("Daymark smoke test passed on 127.0.0.1:3000");
    break;
  }
  await wait(1000);
}
if (!ready) {
  stop();
  process.exitCode = 1;
}
