import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { github, increaseLaunchLimit, jira, OperatorError, readPilot, region, windows } from "./aws.mjs";
import { daymarkStatus, startDaymark, shutdownDaymark } from "./runtime.mjs";
import { samplePilot } from "./sample.mjs";

const sample = process.argv.includes("--sample");
const operator = !sample && process.argv.includes("--operator");
const port = Number(process.env.DAYMARK_DASHBOARD_PORT ?? 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid DAYMARK_DASHBOARD_PORT");
const origin = `http://127.0.0.1:${port}`;
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/assets/binagora.png", ["assets/binagora.png", "image/png"]],
  ...["SignikaNegative-Regular.ttf", "SourceSansPro-Regular.otf", "SourceSansPro-Bold.otf"].map(name =>
    [`/assets/${name}`, [`assets/${name}`, name.endsWith(".ttf") ? "font/ttf" : "font/otf"]]),
]);
const cache = new Map();
let change = { state: "idle" };

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function requestBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? ""))
    throw new OperatorError("Send a JSON request.");
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 1024) throw new OperatorError("Request is too large.");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks)); }
  catch { throw new OperatorError("Invalid JSON."); }
}

function pilot(hours) {
  if (sample) return samplePilot(hours);
  const found = cache.get(hours);
  if (found?.pending || (found && Date.now() < found.expiry)) return found.result;
  const entry = { pending: true, expiry: 0 };
  entry.result = readPilot(hours).catch(error => {
    if (cache.get(hours) === entry) cache.delete(hours);
    throw error;
  }).finally(() => {
    entry.pending = false;
    entry.expiry = Date.now() + 30_000;
  });
  cache.set(hours, entry);
  return entry.result;
}

const server = createServer(async (req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const httpError = (status, message) => json(res, status, { error: message });
  if (req.headers.host !== `127.0.0.1:${port}`) return httpError(403, "Use the dashboard's local 127.0.0.1 URL.");
  try {
    const url = new URL(req.url, origin);
    const route = url.pathname;
    if (req.method === "GET") {
      if (route === "/api/config") return json(res, 200, { sample, operator, jira, github, region });
      if (route === "/api/runtime") return json(res, 200, { daymark: daymarkStatus(), change });
      if (route === "/api/pilot") {
        const hours = Number(url.searchParams.get("hours") ?? 3);
        if (!windows.has(hours)) return httpError(400, "Choose a supported time range.");
        return json(res, 200, await pilot(hours));
      }
      const entry = assets.get(route);
      if (!entry) return httpError(404, "Page not found.");
      const content = await readFile(new URL(`./public/${entry[0]}`, import.meta.url));
      res.writeHead(200, { "Content-Type": entry[1], "Cache-Control": "no-cache" });
      return res.end(content);
    }

    if (req.method !== "POST" || req.headers.origin !== origin) return httpError(403, "Use the local dashboard to perform actions.");
    if (route === "/api/daymark/start") {
      void startDaymark();
      return json(res, 202, daymarkStatus());
    }
    if (route !== "/api/launch-limit" || !operator) return httpError(403, "Operator mode is required.");
    const body = await requestBody(req);
    if (!Number.isSafeInteger(body?.limit) || !Number.isSafeInteger(body?.expected) || body.limit <= body.expected)
      return httpError(400, "Enter a whole number above the current limit.");
    if (change.state === "working") return httpError(409, "A change set is already being processed.");
    change = { state: "working", message: "Checking the stack and building the change set…" };
    void increaseLaunchLimit(body.limit, body.expected, message => { change = { state: "working", message }; })
      .then(() => { change = { state: "done", message: `Launch limit updated to ${body.limit}.` }; })
      .catch(error => { change = { state: "failed", message: error instanceof OperatorError ? error.message : "The update failed. Inspect the stack before retrying." }; })
      .finally(() => cache.clear());
    return json(res, 202, change);
  } catch (error) {
    return httpError(503, error instanceof OperatorError ? error.message : "Data is temporarily unavailable.");
  }
});

for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  shutdownDaymark();
  server.close();
});
server.listen(port, "127.0.0.1", () => console.log(`Daymark dashboard: ${origin}${sample ? " (sample data)" : operator ? " (operator mode)" : ""}`));
