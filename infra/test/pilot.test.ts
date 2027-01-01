import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { DynamoDBStreamEvent, SQSEvent } from "aws-lambda";
import { assess, digest, eventJob, type Job } from "../src/protocol";
import { db, ecs, s3, secrets, sqs, ingress, forward, dispatch, results, stopped } from "../src/handlers";

const issue = "SCRUM-99";
const config = {
  ISSUE: issue,
  BOT_IDS: "a,b,c",
  REVISION: "a".repeat(40),
  SNAPSHOT_HASH: "b".repeat(64),
  TASK_qa: "qa-def",
  TABLE: "journal",
  BUCKET: "evidence",
  CLUSTER: "cluster",
  SG: "group",
  SUBNETS: "one,two",
  MAX_LAUNCHES: "9",
  ACCOUNT_TAG: "Labs",
  STAGE_TAG: "dev",
};
Object.assign(process.env, config);
const fields = {
  project: { key: "SCRUM" },
  issuetype: { name: "Story" },
  labels: ["agent-pilot"],
  summary: "Search",
  description: { type: "doc", content: [{ text: "AC1: Find a task" }] },
  status: { name: "QA AUTOMATION" },
};
const data = {
  webhookEvent: "jira:issue_updated",
  issue: { key: issue, fields },
  user: { accountId: "human" },
  changelog: { id: "5", items: [{ field: "status", fromString: "In Progress", toString: "QA AUTOMATION" }] },
};
const job: Job = {
  ...eventJob(data, config)!,
  state: "running",
  taskArn: "arn",
  taskDefinition: "qa-def",
  started: 1,
};
const task = {
  taskArn: "arn",
  taskDefinitionArn: "qa-def",
  clusterArn: "cluster",
  startedBy: job.id.slice(0, 32),
  lastStatus: "STOPPED",
  stopCode: "EssentialContainerExited" as const,
  containers: [{ name: "agent", exitCode: 0 }],
};
const gap = {
  criterion: 1,
  suite: "unit",
  status: "missing",
  scenario: "Search filters titles",
  rationale: "No test",
};
const report = {
  id: job.id,
  issue,
  role: "qa",
  taskArn: "arn",
  revision: config.REVISION,
  result: { rows: [gap], blockers: [] },
  usage: { inputTokens: 1, outputTokens: 1 },
};
const body = JSON.stringify(report);
const message = { Records: [{ body: job.id }] } as SQSEvent;

// Mock only the network boundary. Keep actual command construction and transactions.
function fake(t: TestContext, client: { send: (...args: never[]) => unknown }, ...replies: unknown[]) {
  const calls: { name: string; input: Record<string, unknown> }[] = [];
  t.mock.method(
    client,
    "send",
    async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      calls.push({ name: cmd.constructor.name, input: structuredClone(cmd.input) });
      if (!replies.length) throw Error("Unexpected API call");
      const value = replies.shift();
      if (value instanceof Error) throw value;
      return structuredCloneSafe(value);
    },
  );
  return calls;
}
function structuredCloneSafe(value: unknown) {
  if (value && typeof value === "object" && "Body" in value) return value;
  return structuredClone(value);
}

test("only a human handoff or new Story in the enabled pilot qualifies", () => {
  assert.equal(job.role, "qa");
  assert.deepEqual(job.story.criteria, ["Find a task"]);
  for (const update of [
    { labels: ["agent-pilot", "foundation"] },
    { issuetype: { name: "Task" } },
    { project: { key: "OTHER" } },
    { labels: [] },
  ])
    assert.equal(
      eventJob({ ...data, issue: { key: issue, fields: { ...fields, ...update } } }, config),
      undefined,
    );
  assert.equal(eventJob({ ...data, user: { accountId: "a" } }, config), undefined);
  assert.equal(eventJob(data, { ...config, ISSUE: "OFF" }), undefined);
  assert.equal(
    eventJob(
      {
        ...data,
        webhookEvent: "jira:issue_created",
        issue: { key: issue, fields: { ...fields, status: { name: "To Do" } } },
      },
      config,
    )?.role,
    "product",
  );
});

test("label mode admits new To Do Stories for Product and keeps QA on the selected key", () => {
  const otherIssue = "SCRUM-100";
  const created = {
    webhookEvent: "jira:issue_created",
    user: data.user,
    issue: { key: otherIssue, fields: { ...fields, status: { name: "To Do" } } },
  };
  const labeled = { ...config, REFINEMENT_BY_LABEL: "ON" };
  assert.equal(eventJob(created, config), undefined);
  for (const ISSUE of [issue, "OFF"]) {
    const product = eventJob(created, { ...labeled, ISSUE });
    assert.equal(product?.role, "product");
    assert.equal(product?.id, digest(otherIssue + "/created"));
    assert.equal(product?.story.key, otherIssue);
    assert.equal(product?.revision, undefined);
  }
  const edits = { ...created, webhookEvent: "jira:issue_updated" };
  assert.equal(eventJob(edits, labeled), undefined);
  for (const update of [
    { labels: [] },
    { labels: ["agent-pilot", "foundation"] },
    { project: { key: "OTHER" } },
    { issuetype: { name: "Task" } },
    { status: { name: "In Progress" } },
  ]) {
    assert.equal(eventJob({
      ...created,
      issue: { ...created.issue, fields: { ...created.issue.fields, ...update } },
    }, labeled), undefined);
  }
  assert.equal(eventJob({ ...data, issue: { ...data.issue, key: otherIssue } }, labeled), undefined);
  assert.equal(eventJob(data, labeled)?.role, "qa");
});

test("[SCRUM-99] human requirement edits rerun the Reviewer and bot label writes do not", () => {
  const updated = {
    ...data,
    issue: { ...data.issue, fields: { ...fields, status: { name: "To Do" } } },
    changelog: { id: "19", items: [{ field: "description" }] },
  };
  const review = eventJob(updated, config);
  assert.equal(review?.role, "product");
  assert.equal(review.reviewChange, "review-19");
  assert.equal(review.id, digest(issue + "/review-19"));
  assert.equal(eventJob({ ...updated, user: { accountId: "a" } }, config), undefined);
  assert.equal(eventJob({ ...updated, changelog: { id: "19", items: [{ field: "labels" }] } }, config), undefined);
});

test("signed label-mode creation is admitted and a repeat delivery reuses its existing job", async (t) => {
  fake(t, secrets, { SecretString: "test" }, { SecretString: "test" });
  const calls = fake(
    t, db, {}, Object.assign(Error(), { name: "TransactionCanceledException" }),
    {}, { Item: { id: digest(issue + "/created") } },
  );
  const previousMode = process.env.REFINEMENT_BY_LABEL;
  t.after(() => {
    process.env.ISSUE = config.ISSUE;
    if (previousMode === undefined) delete process.env.REFINEMENT_BY_LABEL;
    else process.env.REFINEMENT_BY_LABEL = previousMode;
  });
  process.env.ISSUE = "OFF";
  process.env.REFINEMENT_BY_LABEL = "OFF";
  const body = JSON.stringify({
    webhookEvent: "jira:issue_created",
    issue: { key: issue, fields: { ...fields, status: { name: "To Do" } } },
  });
  const headers = {
    "x-hub-signature": "sha256=" + createHmac("sha256", "test").update(body).digest("hex"),
    "x-atlassian-webhook-identifier": "creation",
  };
  assert.equal((await ingress({ body, headers, isBase64Encoded: false })).statusCode, 503);
  process.env.REFINEMENT_BY_LABEL = "ON";
  assert.equal((await ingress({ body, headers, isBase64Encoded: false })).statusCode, 202);
  assert.equal((await ingress({
    body, headers: { ...headers, "x-atlassian-webhook-identifier": "repeat" }, isBase64Encoded: false,
  })).statusCode, 200);
  assert.deepEqual(calls[3].input.Key, { id: digest(issue + "/created") });
});

test("signed QA handoffs for two labeled Stories use the same snapshot and distinct jobs", async (t) => {
  fake(t, secrets, { SecretString: "test" }, { SecretString: "test" }, { SecretString: "test" });
  const calls = fake(t, db, {}, {});
  const previous = process.env.QA_BY_LABEL;
  t.after(() => {
    process.env.ISSUE = config.ISSUE;
    if (previous === undefined) delete process.env.QA_BY_LABEL;
    else process.env.QA_BY_LABEL = previous;
  });
  process.env.ISSUE = "OFF";
  process.env.QA_BY_LABEL = "ON";

  async function deliver(key: string, labels: string[]) {
    const body = JSON.stringify({ ...data, issue: { key, fields: { ...fields, labels } } });
    return ingress({ body, isBase64Encoded: false, headers: {
      "x-hub-signature": "sha256=" + createHmac("sha256", "test").update(body).digest("hex"),
      "x-atlassian-webhook-identifier": key,
    } });
  }

  const keys = ["SCRUM-100", "SCRUM-101"];
  for (const key of keys) assert.equal((await deliver(key, ["agent-pilot"])).statusCode, 202);
  assert.equal((await deliver("SCRUM-102", ["agent-pilot", "foundation"])).statusCode, 204);
  assert.equal(calls.length, keys.length);
  for (const [index, key] of keys.entries()) {
    const writes = calls[index].input.TransactItems as { Put: { Item: Job } }[];
    const job = writes.find(({ Put }) => Put.Item.role === "qa")?.Put.Item;
    assert.ok(job);
    assert.equal(job.id, digest(key + "/transition-5"));
    assert.equal(job.story.key, key);
    assert.equal(job.revision, config.REVISION);
    assert.equal(job.snapshotHash, config.SNAPSHOT_HASH);
  }
});

test("signature covers the raw bytes and the receipt and job share one transaction", async (t) => {
  const raw = JSON.stringify(data);
  const headers = {
    "x-atlassian-webhook-identifier": "delivery",
    "x-hub-signature": "sha256=" + createHmac("sha256", "test").update(raw).digest("hex"),
  };
  const event = { body: Buffer.from(raw).toString("base64"), isBase64Encoded: true, headers };
  fake(t, secrets, ...Array(4).fill({ SecretString: "test" }));
  const calls = fake(
    t,
    db,
    {},
    Object.assign(Error(), { name: "TransactionCanceledException" }),
    { Item: { id: "receipt" } },
    Error("database offline"),
  );
  assert.equal((await ingress({ ...event, body: "AA==" })).statusCode, 401);
  assert.equal(calls.length, 0);
  assert.equal((await ingress(event)).statusCode, 202);
  const items = calls[0].input.TransactItems as { Put: { Item: { id: string } } }[];
  assert.deepEqual(
    items.map((i) => i.Put.Item.id),
    ["receipt/" + digest("delivery"), job.id],
  );
  assert.equal((await ingress(event)).statusCode, 200);
  await assert.rejects(ingress(event), /database offline/);
});

test("only pending inserts enter the FIFO group with a stable deduplication ID", async (t) => {
  const calls = fake(t, sqs, {});
  await forward({
    Records: ["INSERT", "MODIFY"].map((eventName) => ({
      eventName,
      dynamodb: {
        NewImage: {
          id: { S: job.id },
          issue: { S: issue },
          state: { S: "pending" },
        },
      },
    })),
  } as DynamoDBStreamEvent);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].input.MessageGroupId, issue);
  assert.equal(calls[0].input.MessageDeduplicationId, job.id);
});

test("a busy lock prevents ECS launch", async (t) => {
  const calls = fake(t, db, { Item: { ...job, state: "pending" } }, Error("busy"));
  const launches = fake(t, ecs);
  await assert.rejects(dispatch(message), /busy/);
  assert.match(JSON.stringify(calls[1]), /lock\/SCRUM-99/);
  assert.equal(launches.length, 0);
});
test("launch retries use the same ECS token and never consume another credit", async (t) => {
  const started = Math.floor(Date.now() / 1000);
  const calls = fake(
    t,
    db,
    { Item: { ...job, state: "pending" } },
    {},
    { Item: { ...job, state: "launching", started } },
    {},
    { Item: job },
  );
  const log = t.mock.method(console, "log", () => {});
  const inputs = fake(t, s3, {}, {});
  const launches = fake(t, ecs, Error("timeout"), { tasks: [task] });
  await assert.rejects(dispatch(message), /timeout/);
  await dispatch(message);
  await dispatch(message);
  for (const call of inputs) assert.equal(call.input.Tagging, "Project=qa-dashboard");
  for (const call of launches) {
    assert.deepEqual(call.input.tags, [
      { key: "Project", value: "qa-dashboard" },
      { key: "Account", value: "Labs" },
      { key: "STAGE", value: "dev" },
    ]);
  }
  assert.deepEqual(
    launches.map((l) => l.input.clientToken),
    [job.id, job.id],
  );
  assert.equal(calls.filter((c) => c.name === "TransactWriteCommand").length, 1);
  assert.match(JSON.stringify(calls[3]), /taskArn/);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), {
    event: "daymark.job.state", state: "admitted", role: "qa", issue, jobId: job.id,
  });
});

test("mismatched tasks cannot release locks, nonzero exits fail without reading a report", async (t) => {
  const calls = fake(t, db, Error("conflict"), {});
  const log = t.mock.method(console, "log", () => {});
  fake(t, s3);
  await stopped(job, { ...task, taskArn: "other" });
  await stopped(job, { ...task, startedBy: "other" });
  await stopped(job, { ...task, lastStatus: "RUNNING" });
  assert.equal(calls.length, 0);
  const failedTask = { ...task, containers: [{ name: "agent", exitCode: 1 }] };
  await assert.rejects(stopped(job, failedTask), /conflict/);
  assert.equal(log.mock.callCount(), 0);
  await stopped(job, failedTask);
  const event = JSON.parse(log.mock.calls[0].arguments[0]);
  assert.deepEqual(event, {
    event: "daymark.job.state", state: "failed", role: "qa", issue, jobId: job.id,
    durationSeconds: event.durationSeconds,
  });
  assert.ok(Number.isInteger(event.durationSeconds) && event.durationSeconds >= 0);
  assert.match(JSON.stringify(calls[0]), /failed/);
  assert.match(JSON.stringify(calls[0]), /lock\/SCRUM-99/);
});
test("a valid QA report releases its lock and enqueues only missing coverage atomically", async (t) => {
  const calls = fake(t, db, {}, {});
  const response = {
    Body: { transformToString: async () => body },
    ContentLength: body.length,
    ChecksumSHA256: Buffer.from(digest(body), "hex").toString("base64"),
  };
  fake(t, s3, response, { ...response, ChecksumSHA256: "wrong" });
  await stopped(job, task);
  assert.match(JSON.stringify(calls[0]), /automation/);
  assert.match(JSON.stringify(calls[0]), new RegExp('"qaJobId":"' + job.id + '"'));
  assert.match(JSON.stringify(calls[0]), /lock\/SCRUM-99/);
  await stopped(job, task);
  assert.match(JSON.stringify(calls[1]), /failed/);
  assert.doesNotMatch(JSON.stringify(calls[1]), /automation/);
});
test("a blocker, a stale revision or a different task never triggers automation", () => {
  for (const change of [{ revision: "f".repeat(40) }, { taskArn: "wrong" }, { issue: "SCRUM-2" }])
    assert.throws(() => assess(job, JSON.stringify({ ...report, ...change })));
  assert.deepEqual(
    assess(job, JSON.stringify({ ...report, result: { rows: [gap], blockers: ["Ambiguous"] } })),
    { state: "blocked" },
  );
});
test("scheduled events with empty detail stop stale work and await terminal evidence", async (t) => {
  const calls = fake(t, db, { Item: { launches: 10 } }, { Items: [job] });
  const log = t.mock.method(console, "log", () => {});
  const tasks = fake(t, ecs, { tasks: [{ ...task, lastStatus: "RUNNING" }] }, {});
  await results({ detail: {} });
  assert.deepEqual(
    tasks.map((c) => c.name),
    ["DescribeTasksCommand", "StopTaskCommand"],
  );
  assert.deepEqual(calls.map((c) => c.name), ["GetCommand", "ScanCommand"]);
  assert.deepEqual(calls[0].input.Key, { id: "meter" });
  assert.equal(calls[0].input.ConsistentRead, true);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), {
    event: "daymark.pilot.capacity", launchesUsed: 10, launchLimit: 9, launchesAvailable: 0,
  });
});

test("a failed meter read leaves reconciliation active and reports capacity as unavailable", async (t) => {
  const calls = fake(t, db, Error("missing access"), { Items: [] });
  const log = t.mock.method(console, "log", () => {});
  await results({});
  assert.deepEqual(calls.map((c) => c.name), ["GetCommand", "ScanCommand"]);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), {
    event: "daymark.pilot.capacity", launchLimit: 9, meterStatus: "unavailable",
  });
});
