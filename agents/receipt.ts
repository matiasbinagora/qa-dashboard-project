import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { matchesWebhook } from "../lib/pilot";
import { mkdirSync, writeFileSync } from "node:fs";

// This short-lived listener exercises the production signature check without dispatch privileges.
async function listen() {
  if (!process.env.JIRA_WEBHOOK_SECRET) throw Error("Missing webhook secret");
  delete process.env.PILOT_DB_HOST;
  delete process.env.PILOT_MODE;
  const { POST } = await import("../app/api/jira/webhook/route");
  const path = "/api/jira/webhook";
  const output = "test-results/pilot/SCRUM-14";
  mkdirSync(output, { recursive: true });
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    if (!matchesWebhook(req.method, req.url)) return res.writeHead(404).end();
    try {
      const headers = new Headers();
      for (const name of ["x-hub-signature", "x-atlassian-webhook-identifier"]) {
        const value = req.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1048576) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const response = await POST(
        new Request("http://localhost" + path, { method: "POST", headers, body }),
      );
      if (!response.ok) {
        console.log("Rejected delivery", response.status);
        return res.writeHead(response.status).end();
      }
      const { eligible, dispatched } = await response.json();
      const event = JSON.parse(body.toString("utf8"));
      if (
        !eligible ||
        dispatched ||
        event?.issue?.key !== "SCRUM-14" ||
        event.webhookEvent !== "jira:issue_updated"
      )
        return res.writeHead(204).end();
      const delivery = createHash("sha256")
        .update(headers.get("x-atlassian-webhook-identifier")!)
        .digest("hex");
      const receipt = {
        receivedAt: new Date().toISOString(),
        delivery,
        issue: "SCRUM-14",
        signed: true,
        event: event.webhookEvent,
        status: event.issue.fields.status?.name,
        dispatched: false,
      };
      try {
        writeFileSync(output + "/receipt-" + delivery + ".json", JSON.stringify(receipt, null, 2), {
          flag: "wx",
          mode: 0o600,
        });
        console.log(receipt);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
      res.writeHead(204).end();
    } catch {
      console.error("Delivery could not be processed");
      res.writeHead(503).end();
    }
  });
  server.listen(3220, "127.0.0.1", () =>
    console.log("Listening for signed SCRUM-14 updates on loopback port 3220"),
  );
  const timer = setTimeout(() => server.close(), 15 * 60 * 1000);
  timer.unref();
}
listen().catch(() => {
  console.error("Unable to start the receipt listener");
  process.exitCode = 1;
});
