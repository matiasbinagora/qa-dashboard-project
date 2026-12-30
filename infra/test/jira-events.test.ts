import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamoDBStreamEvent } from "aws-lambda";
import { publishJiraEvents, type JiraEventPorts } from "../src/jira-events";

const issue = "SCRUM-17";
const id = "a".repeat(64);
const config = { ISSUE: issue, JIRA_FEEDBACK: "ON", BOT_IDS: "refiner,qa,author",
  REVISION: "b".repeat(40), SNAPSHOT_HASH: "c".repeat(64) };

function fixture(role: string, state: string, eventName: "MODIFY" | "INSERT" = "MODIFY") {
  const reportHash = "e".repeat(64);
  const row = { issue, id, role, state, reportHash, revision: config.REVISION, snapshotHash: config.SNAPSHOT_HASH };
  const event: DynamoDBStreamEvent = { Records: [{eventName, dynamodb: {
    NewImage: Object.fromEntries(Object.entries(row).map(([k, v]) => [k, {S: v}])),
  }}] };
  const calls: unknown[] = [];
  const ports: JiraEventPorts = {
    read: async () => { calls.push("read"); return row; },
    report: async () => { calls.push("report"); return "report"; },
    credentials: async role => { calls.push(role); return {email: "bot@example.invalid", token: "stub"}; },
    publish: async (issue, id, role, _evidence, bot) => { calls.push([issue,id,role,bot.accountId]); },
    notice: async (issue, id, state, _record, bot) => { calls.push([issue,id,state,bot.accountId]); },
  };
  return { event, calls, ports, row };
}

test("[SCRUM-17] terminal Product and QA jobs route to their own bots", async () => {
  for (const [role, state, accountId] of [
    ["product", "completed", "refiner"], ["qa", "completed", "qa"], ["qa", "blocked", "qa"],
  ]) {
    const f = fixture(role,state);
    await publishJiraEvents(f.event,config,f.ports);
    assert.deepEqual(f.calls,["read","report",role,[issue,id,role,accountId]]);
  }
});

test("[SCRUM-17] QA queued, running and failed notices never load an S3 report", async () => {
  for (const [state, eventName] of [["pending", "INSERT"], ["running", "MODIFY"], ["failed", "MODIFY"]] as const) {
    const f = fixture("qa", state, eventName);
    await publishJiraEvents(f.event, config, f.ports);
    assert.deepEqual(f.calls, ["read", "qa", [issue, id, state, "qa"]]);
  }
});

test("[SCRUM-17] no publication on unrelated events, stale snapshot or switched-off intake", async () => {
  for (const f of [fixture("automation","completed"), fixture("product","blocked"),
    fixture("product","completed","INSERT"), fixture("product","pending","INSERT"),
    fixture("qa","pending"), fixture("qa","running","INSERT")]) {
    await publishJiraEvents(f.event,config,f.ports);
    assert.deepEqual(f.calls,[]);
  }
  const f=fixture("qa","completed");
  await publishJiraEvents(f.event,{...config,JIRA_FEEDBACK:"OFF"},f.ports);
  await publishJiraEvents(f.event,{...config,ISSUE:"SCRUM-2"},f.ports);
  assert.deepEqual(f.calls,[]);
  await publishJiraEvents(f.event,{...config,SNAPSHOT_HASH:"d".repeat(64)},f.ports);
  f.row.reportHash="0".repeat(64);
  await publishJiraEvents(f.event,config,f.ports);
  assert.deepEqual(f.calls,["read","read"]);
});

test("[SCRUM-17] a delayed QA progress event is ignored after the job completes", async () => {
  const f = fixture("qa", "pending", "INSERT");
  f.row.state = "completed";
  await publishJiraEvents(f.event, config, f.ports);
  assert.deepEqual(f.calls, ["read"]);
});

test("label mode publishes Product reports for their own Story while QA stays keyed", async () => {
  const labeled = { ...config, ISSUE: "OFF", REFINEMENT_BY_LABEL: "ON" };
  const product = fixture("product", "completed");
  await publishJiraEvents(product.event, labeled, product.ports);
  assert.deepEqual(product.calls, ["read", "report", "product", [issue, id, "product", "refiner"]]);

  const mismatch = fixture("product", "completed");
  mismatch.row.issue = "SCRUM-2";
  await publishJiraEvents(mismatch.event, labeled, mismatch.ports);
  assert.deepEqual(mismatch.calls, ["read"]);

  for (const qa of [fixture("qa", "completed"), fixture("qa", "pending", "INSERT")]) {
    await publishJiraEvents(qa.event, labeled, qa.ports);
    assert.deepEqual(qa.calls, []);
  }
});

test("QA label mode posts progress and coverage to the admitted Story", async () => {
  const labeled = { ...config, ISSUE: "OFF", QA_BY_LABEL: "ON" };
  const pending = fixture("qa", "pending", "INSERT");
  await publishJiraEvents(pending.event, labeled, pending.ports);
  assert.deepEqual(pending.calls, ["read", "qa", [issue, id, "pending", "qa"]]);
  const completed = fixture("qa", "completed");
  await publishJiraEvents(completed.event, labeled, completed.ports);
  assert.deepEqual(completed.calls, ["read", "report", "qa", [issue, id, "qa", "qa"]]);

  const mismatch = fixture("qa", "completed");
  mismatch.row.issue = "SCRUM-2";
  await publishJiraEvents(mismatch.event, labeled, mismatch.ports);
  assert.deepEqual(mismatch.calls, ["read"]);
});
