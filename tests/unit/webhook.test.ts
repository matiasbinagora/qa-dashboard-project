import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST } from "../../app/api/jira/webhook/route";

const secret = "fixture-only";
beforeEach(() => { vi.stubEnv("JIRA_WEBHOOK_SECRET", secret); });
afterEach(() => { vi.unstubAllEnvs(); });

function receive(labels: string[], project = "SCRUM", type = "Story",
                 event = "jira:issue_created", id = "delivery-1", signingKey = secret) {
  const body = JSON.stringify({
    webhookEvent:event, issue:{key:project+"-10",fields:{
      project:{key:project},issuetype:{name:type},labels,
    }},
  });
  return POST(new Request("http://localhost/api/jira/webhook", {
    method:"POST", body, headers:{
      "X-Hub-Signature":"sha256="+createHmac("sha256",signingKey).update(body).digest("hex"),
      "X-Atlassian-Webhook-Identifier":id,
    },
  }));
}

test("Foundation and unrelated events never qualify for dispatch", async () => {
  const pilot = ["agent-pilot"];
  for (const response of await Promise.all([
    receive(["foundation","daymark-f01"]), receive([...pilot,"foundation"]), receive([]),
    receive(pilot,"OTHER"), receive(pilot,"SCRUM","Task"),
    receive(pilot,"SCRUM","Story","comment_created"),
  ])) {
    expect(await response.json()).toEqual({eligible:false,dispatched:false});
  }
});

test("Signed pilot events are classified without invoking agents on retries", async () => {
  for (const event of ["jira:issue_created","jira:issue_updated","jira:issue_updated"]) {
    const response = await receive(["agent-pilot"],"SCRUM","Story",event);
    expect(await response.json()).toEqual({eligible:true,dispatched:false});
  }
});

test("Reject invalid signatures and missing delivery IDs", async () => {
  expect((await receive([],undefined,undefined,undefined,"event","wrong")).status).toBe(401);
  expect((await receive([],undefined,undefined,undefined,"")).status).toBe(400);
  vi.stubEnv("JIRA_WEBHOOK_SECRET","");
  expect((await receive([])).status).toBe(503);
});
