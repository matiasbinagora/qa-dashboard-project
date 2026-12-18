import { createHmac, timingSafeEqual } from "node:crypto";

import { classify, enqueue, pilotDatabase } from "../../../../lib/pilot";

const database = process.env.PILOT_DB_HOST ? pilotDatabase(process.env.PILOT_DB_HOST) : null;

export async function POST(request: Request) {
  const secret = process.env.JIRA_WEBHOOK_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  const signature = request.headers.get("X-Hub-Signature");
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    return new Response(null, { status: 401 });
  }
  const raw = Buffer.from(await request.arrayBuffer());
  const expected = createHmac("sha256", secret).update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) {
    return new Response(null, { status: 401 });
  }
  const delivery = request.headers.get("X-Atlassian-Webhook-Identifier")?.trim();
  if (!delivery || delivery.length > 255) {
    return new Response(null, { status: 400 });
  }
  let event: unknown;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  }
  const { eligible, job } = classify(event, (process.env.PILOT_BOT_IDS ?? "").split(","));
  const mode = process.env.PILOT_MODE;
  if (!database || !job || (mode !== "fixture" && mode !== "live"))
    return Response.json({ eligible, dispatched: false });
  if (mode === "live" && job.issue !== process.env.PILOT_ISSUE)
    return Response.json({ eligible: false, dispatched: false });
  try {
    const runId = await enqueue(database, delivery, job, mode);
    return Response.json(
      { eligible, dispatched: !!runId, duplicate: !runId, runId },
      { status: runId ? 202 : 200 },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
}
