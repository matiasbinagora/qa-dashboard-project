// Run as a preload inside the read-only agent image with Docker --network none.
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";

const role = process.env.ROLE;
const invalidCoverage = process.env.DAYMARK_FIXTURE_INVALID_COVERAGE === "1";
assert.ok(!invalidCoverage || role === "qa");
const id = "a".repeat(64);
const revision = "b".repeat(40);
const issue = "SCRUM-99";
const taskArn = "fixture-task";
const gap = {
  criterion: 1,
  suite: "unit",
  status: "missing",
  scenario: "Find matching titles",
  rationale: "Missing test",
};
const snapshot = JSON.stringify({
  revision,
  files: { "lib/tasks.ts": "export const find = (title:string) => title.includes('abc')" },
});
const job = {
  id,
  role,
  issue,
  story: {
    key: issue,
    project: "SCRUM",
    type: "Story",
    labels: ["agent-pilot"],
    status: role === "product" ? "To Do" : "QA AUTOMATION",
    summary: "Search",
    description: "Find matching titles",
    comments: [],
    criteria: ["Find matching titles"],
  },
  ...(role === "product"
    ? {}
    : { revision, snapshotHash: createHash("sha256").update(snapshot).digest("hex") }),
  ...(role === "automation" ? { gaps: [gap] } : {}),
};
const answers = {
  product: { verdict: "ready", rationale: "Requirements are explicit.", blockers: [], suggestions: [] },
  qa: { rows: [{ ...gap, status: "planned", cases: [{ given: "a matching title", when: "I search", then: "I see the task" }] }] },
  automation: {
    blockers: [],
    files: [
      {
        path: "tests/unit/SCRUM-99-ac1.test.ts",
        source: `import {test,expect} from "vitest";
    import {find} from "../../lib/tasks";
    test("[SCRUM-99] Find matching titles",()=>{ expect(find("abc")).toBe(true); });`,
      },
    ],
  },
};
assert.ok(Object.hasOwn(answers, role));
if (invalidCoverage) {
  answers.qa.rows = [{ ...answers.qa.rows[0], criterion: 2, scenario: "private fixture text" }];
}
let reported = false;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const part of req) chunks.push(part);
  const path = req.url.split("?")[0];
  const send = (value) => {
    const body = JSON.stringify(value);
    res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
    res.end(body);
  };
  if (path === "/task") return send({ TaskARN: taskArn });
  if (path === "/fixture/inputs/" + role + "/" + id + ".json") return send(job);
  if (path === "/fixture/snapshots/" + revision + ".json" && role === "automation")
    return send(JSON.parse(snapshot));
  if (path === "/v1/responses")
    return send({
      id: "resp_1",
      object: "response",
      status: "completed",
      output: [
        {
          id: "msg_1",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: JSON.stringify(answers[role]), annotations: [] }],
        },
      ],
      usage: {
        input_tokens: 12,
        output_tokens: 8,
        total_tokens: 20,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    });
  if (req.method === "PUT" && path === "/fixture/reports/" + role + "/" + id + ".json") {
    assert.ok(!invalidCoverage, "Invalid coverage must never write a report");
    const body = Buffer.concat(chunks);
    assert.equal(req.headers["x-amz-checksum-sha256"], createHash("sha256").update(body).digest("base64"));
    assert.equal(req.headers["if-none-match"], "*");
    assert.equal(req.headers["x-amz-tagging"], "Project=qa-dashboard");
    const report = JSON.parse(body);
    assert.equal(report.taskArn, taskArn);
    assert.equal(report.role, role);
    assert.equal(report.usage.inputTokens, 12);
    if (role === "product") assert.deepEqual(report.result, answers.product);
    else if (role === "qa") assert.deepEqual(report.result, {
      mode: "plan", rows: answers.qa.rows.map(row => ({ ...row, status: "missing" })), blockers: [],
    });
    else assert.deepEqual(report.result, { files: answers.automation.files });
    reported = true;
    console.log(role + " report verified");
    return res.end();
  }
  throw Error("Unexpected fixture request " + path);
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
server.unref();
const endpoint = "http://127.0.0.1:" + server.address().port;
Object.assign(process.env, {
  AWS_REGION: "us-east-1",
  AWS_ACCESS_KEY_ID: "fixture",
  AWS_SECRET_ACCESS_KEY: "fixture",
  AWS_ENDPOINT_URL_S3: endpoint,
  ECS_CONTAINER_METADATA_URI_V4: endpoint,
  OPENAI_BASE_URL: endpoint + "/v1",
  OPENAI_API_KEY: "fixture",
  OPENAI_MODEL: "gpt-5.4-mini",
  BUCKET: "fixture",
  JOB_ID: id,
  TSX_DISABLE_CACHE: "1",
});
process.on("exit", () => {
  if (!reported && !invalidCoverage) process.exitCode = 1;
});
