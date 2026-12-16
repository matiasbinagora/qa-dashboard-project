import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { enqueueJiraEvent } from "../../../../lib/jira-orchestrator";

export const runtime = "nodejs";

function isValidSignature(rawBody: string, signature: string | null) {
  const secret = process.env.JIRA_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const actual = signature.replace(/^sha256=/, "");
  return actual.length === expected.length && timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!isValidSignature(rawBody, request.headers.get("x-hub-signature"))) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }
  const eventId = request.headers.get("x-atlassian-webhook-identifier");
  if (!eventId) return NextResponse.json({ error: "Missing webhook identifier" }, { status: 400 });
  try {
    const payload = JSON.parse(rawBody) as Record<string, unknown>;
    const accepted = enqueueJiraEvent(eventId, payload);
    return NextResponse.json({ accepted }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }
}
