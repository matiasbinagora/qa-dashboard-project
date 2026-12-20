import { roles } from "./protocol";

export type WorkerStage =
  | "configuration"
  | "task_metadata"
  | "job_read"
  | "job_validation"
  | "snapshot_read"
  | "snapshot_validation"
  | "model"
  | "output_validation"
  | "report_write";

const safeReasons = new Map([
  ["Coverage references an unknown test", "unknown_test_reference"],
  ["Invalid coverage mapping", "invalid_coverage_mapping"],
  ["Incomplete coverage mapping", "incomplete_coverage_mapping"],
  ["Rejected test proposal", "rejected_test_proposal"],
  ["Missing proposed tests", "incomplete_test_proposal"],
  ["Snapshot digest mismatch", "snapshot_digest_mismatch"],
  ["Invalid snapshot", "invalid_snapshot"],
  ["Invalid object size", "invalid_object_size"],
  ["Missing QA handoff", "missing_qa_handoff"],
  ["Unexpected input", "unexpected_job_identity"],
  ["Missing task ARN", "invalid_task_metadata"],
  ["Missing configuration", "missing_configuration"],
  ["Report too large", "report_too_large"],
]);

export function workerFailure(stage: WorkerStage, error: unknown, env: NodeJS.ProcessEnv) {
  let reason = "unexpected_error";
  if (error instanceof Error) {
    reason = safeReasons.get(error.message) ?? reason;
    if (reason === "unexpected_error") {
      if (error instanceof SyntaxError) reason = "invalid_json";
      else if (["ZodError", "ModelBehaviorError"].includes(error.name)) reason = "schema_validation";
      else if (["TimeoutError", "AbortError", "APIConnectionTimeoutError"].includes(error.name))
        reason = "timeout";
      else if (["NoSuchKey", "NotFound"].includes(error.name)) reason = "object_not_found";
      else if (["AccessDenied", "AccessDeniedException"].includes(error.name)) reason = "access_denied";
      else if (error.name === "RateLimitError") reason = "rate_limited";
      else if (["AuthenticationError", "PermissionDeniedError"].includes(error.name))
        reason = "provider_access_denied";
    }
  }

  return {
    event: "daymark.worker.failed",
    stage,
    reason,
    ...(roles.some(role => role === env.ROLE) ? { role: env.ROLE } : {}),
    ...(/^[a-f0-9]{64}$/.test(env.JOB_ID ?? "") ? { jobId: env.JOB_ID } : {}),
  };
}
