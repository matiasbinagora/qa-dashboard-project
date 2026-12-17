import { createHmac, timingSafeEqual } from "node:crypto";

type JiraEvent = {
  webhookEvent?: string;
  issue?: {
    key?: string;
    fields?: {
      project?: { key?: string };
      issuetype?: { name?: string };
      labels?: string[];
    };
  };
};

function eligible(event: JiraEvent | null) {
  const fields = event?.issue?.fields;
  const labels = fields?.labels;
  return (event?.webhookEvent === "jira:issue_created" || event?.webhookEvent === "jira:issue_updated")
    && /^SCRUM-[1-9]\d*$/.test(event.issue?.key ?? "")
    && fields?.project?.key === "SCRUM"
    && fields.issuetype?.name === "Story"
    && Array.isArray(labels) && labels.includes("agent-pilot") && !labels.includes("foundation");
}

// Phase 3 only classifies signed deliveries. No agent dispatch or Jira writes.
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
  if (!request.headers.get("X-Atlassian-Webhook-Identifier")?.trim()) {
    return new Response(null, { status: 400 });
  }
  let event: JiraEvent;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  }
  return Response.json({ eligible: eligible(event), dispatched: false });
}
