import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamoDBStreamEvent } from "aws-lambda";
import { publishAutomationEvents } from "../src/automation-events";
import { digest } from "../src/protocol";

const qaJobId = "a".repeat(64);
const row = {
  id: digest(qaJobId + "/automation"),
  qaJobId,
  issue: "SCRUM-16",
  revision: "b".repeat(40),
  snapshotHash: "c".repeat(64),
  reportHash: "d".repeat(64),
  role: "automation",
  state: "completed",
};
const config = {
  AUTO_PUBLISH: "ON", ISSUE: row.issue, REVISION: row.revision, SNAPSHOT_HASH: row.snapshotHash,
};

function event(image: Record<string, string>, eventName: "MODIFY" | "INSERT" = "MODIFY"): DynamoDBStreamEvent {
  return { Records: [{ eventName, dynamodb: {
    NewImage: Object.fromEntries(Object.entries(image).map(([name, value]) => [name, { S: value }])),
  } }] };
}

test("a current completed Automation report publishes only the bound journal record", async () => {
  const calls: unknown[] = [];
  const ports = {
    read: async id => { assert.equal(id, row.id); return row; },
    publish: async record => { calls.push(record); },
  } satisfies Parameters<typeof publishAutomationEvents>[2];
  await publishAutomationEvents(event(row), config, ports);
  await publishAutomationEvents(event(row), { ...config, ISSUE: "OFF", QA_BY_LABEL: "ON" }, ports);
  assert.deepEqual(calls, [row, row]);
});

test("disabled, stale, unrelated and mismatched Automation events cannot publish", async () => {
  const ports = {
    read: async () => assert.fail("unexpected journal read"),
    publish: async () => assert.fail("unexpected publication"),
  };
  for (const image of [
    { ...row, state: "blocked" },
    { ...row, role: "qa" },
    { ...row, issue: "SCRUM-99" },
    { ...row, revision: "f".repeat(40) },
    { ...row, snapshotHash: "f".repeat(64) },
    { ...row, qaJobId: "f".repeat(64) },
    { ...row, qaJobId: "" },
  ]) await publishAutomationEvents(event(image), config, ports);
  await publishAutomationEvents(event(row, "INSERT"), config, ports);
  await publishAutomationEvents(event(row), { ...config, AUTO_PUBLISH: "OFF" }, ports);
  await publishAutomationEvents(event(row), { ...config, ISSUE: "OFF", REFINEMENT_BY_LABEL: "ON" }, ports);
  const labeled = { ...config, ISSUE: "OFF", QA_BY_LABEL: "ON" };
  await publishAutomationEvents(event({ ...row, issue: "OTHER-16" }), labeled, ports);
  await publishAutomationEvents(event({ ...row, revision: "f".repeat(40) }), labeled, ports);
  await publishAutomationEvents(event(row), labeled, {
    ...ports, read: async () => ({ ...row, issue: "SCRUM-99" }),
  });
  await publishAutomationEvents(event(row), config, {
    ...ports, read: async () => ({ ...row, reportHash: "f".repeat(64) }),
  });
});

test("[SCRUM-16] a blocked authoring report can go to Jira with PR publication disabled", async () => {
  const blocked = { ...row, state: "blocked" };
  const received: unknown[] = [];
  await publishAutomationEvents(event(blocked), { ...config, AUTO_PUBLISH: "OFF", JIRA_FEEDBACK: "ON" }, {
    read: async () => blocked,
    publish: async record => { received.push(record); },
  });
  assert.deepEqual(received, [blocked]);
});
