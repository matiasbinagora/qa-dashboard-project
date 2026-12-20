import assert from "node:assert/strict";
import { test } from "node:test";
import { workerFailure } from "../src/worker-diagnostics";

test("[SCRUM-16] a recognizable QA validation failure reports only fixed fields", () => {
  assert.deepEqual(workerFailure("output_validation", Error("Coverage references an unknown test"), {
    ROLE: "qa", JOB_ID: "a".repeat(64), OPENAI_API_KEY: "private",
  }), {
    event: "daymark.worker.failed", stage: "output_validation", reason: "unknown_test_reference",
    role: "qa", jobId: "a".repeat(64),
  });
});

test("[SCRUM-16] unknown errors and invalid identifiers cannot leak raw input", () => {
  const error = new Error("private model output or credential");
  error.name = "private unsafe error name";
  assert.deepEqual(workerFailure("model", error, {
    ROLE: "private role", JOB_ID: "private job",
  }), {
    event: "daymark.worker.failed", stage: "model", reason: "unexpected_error",
  });
});
