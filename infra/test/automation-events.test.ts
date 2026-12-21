import assert from "node:assert/strict";
import { test } from "node:test";
import type { DynamoDBStreamEvent } from "aws-lambda";
import { dispatchAutomationEvents } from "../src/automation-events";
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

test("a current completed Automation report dispatches only the Story and linked QA job", async () => {
  const calls: string[][] = [];
  await dispatchAutomationEvents(event(row), config, {
    read: async id => { assert.equal(id, row.id); return row; },
    dispatch: async (...args) => { calls.push(args); },
  });
  assert.deepEqual(calls, [[row.issue, qaJobId]]);
});

test("disabled, stale, unrelated and mismatched Automation events cannot dispatch", async () => {
  const ports = {
    read: async () => assert.fail("unexpected journal read"),
    dispatch: async () => assert.fail("unexpected dispatch"),
  };
  for (const image of [
    { ...row, state: "blocked" },
    { ...row, role: "qa" },
    { ...row, issue: "SCRUM-99" },
    { ...row, revision: "f".repeat(40) },
    { ...row, snapshotHash: "f".repeat(64) },
    { ...row, qaJobId: "f".repeat(64) },
    { ...row, qaJobId: "" },
  ]) await dispatchAutomationEvents(event(image), config, ports);
  await dispatchAutomationEvents(event(row, "INSERT"), config, ports);
  await dispatchAutomationEvents(event(row), { ...config, AUTO_PUBLISH: "OFF" }, ports);
  await dispatchAutomationEvents(event(row), config, {
    ...ports, read: async () => ({ ...row, reportHash: "f".repeat(64) }),
  });
});
