import assert from "node:assert/strict";
import { test } from "node:test";
import { example, answers } from "../../agents/fixtures";
import { jiraReport, syncReport } from "../src/jira-feedback";
import { digest } from "../src/protocol";

const usage = { inputTokens: 1, outputTokens: 1 };
function evidence(role: "product" | "qa", blocked = false) {
  const id = digest(example.key + (role === "product" ? "/created" : "/transition-1"));
  const story = { ...example, status: role === "product" ? "To Do" : "QA AUTOMATION" };
  const revision = role === "product" ? undefined : "a".repeat(40);
  const result = role === "product"
    ? answers.product
    : { mode: "plan", rows: answers.qa.rows, blockers: blocked ? ["Clarify expected filters."] : [] };
  const record = { id, role, story, revision, issue: story.key, taskArn: "task", state: blocked ? "blocked" : "completed" };
  const body = JSON.stringify({ ...record, revision: revision ?? null, usage, result });
  return { id, body, record: { ...record, reportHash: digest(body) } };
}

test("[SCRUM-16] Product report requires the verified creation job", async () => {
  const product = evidence("product");
  const report = jiraReport(example.key, product.id, "product", product);
  assert.equal(report.role, "product");
  assert.throws(() => jiraReport(example.key, product.id, "product", { ...product, body: product.body + " " }));
  assert.throws(() => jiraReport("SCRUM-2", product.id, "product", product));
  assert.deepEqual(await syncReport(example.key, product.id, "product", product, {
    publish: false, current: async () => { throw Error("Dry run used external state"); },
  }), { issue: example.key, role: "product", state: "verified" });
});

test("[SCRUM-16] QA publishes the plan independently of Test Author and includes blockers", () => {
  for (const blocked of [false, true]) {
    const qa = evidence("qa", blocked);
    const report = jiraReport(example.key, qa.id, "qa", qa);
    assert.equal(report.role, "qa");
    assert.equal(report.state, blocked ? "blocked" : "completed");
    assert.match(report.message.sections![0].items[0], /AC1 · unit · planned/);
    assert.equal(report.message.title, blocked ? "QA test plan needs clarification" : "QA test plan");
    assert.equal(report.message.links?.[0].label, "Analyzed revision aaaaaaa");
    if (blocked) assert.deepEqual(report.message.sections![1].items, ["Clarify expected filters."]);
  }
});
