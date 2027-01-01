import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { assertScope, blockedProposal, matrix, proposal, request, type Request } from "../../agents/contracts";
import { execute } from "../../agents/roles";
import { checkMatrix, checkPatch } from "../../agents/workflow";
import { digest, hash, objectKey, objectTags, work, roles } from "./protocol";
import { workerFailure, type WorkerStage } from "./worker-diagnostics";

const env = process.env;
const storage = new S3Client({});
let stage: WorkerStage = "configuration";
async function get(Key: string) {
  const response = await storage.send(new GetObjectCommand({ Bucket: env.BUCKET, Key }));
  if (!response.Body || !response.ContentLength || response.ContentLength > 1024 * 1024)
    throw Error("Invalid object size");
  return response.Body.transformToString();
}

async function main() {
  const id = hash.parse(env.JOB_ID);
  const role = roles.find((r) => r === env.ROLE);
  if (!role || !env.OPENAI_MODEL || !env.OPENAI_API_KEY) throw Error("Missing configuration");
  stage = "task_metadata";
  const metadata = await fetch(env.ECS_CONTAINER_METADATA_URI_V4 + "/task", {
    signal: AbortSignal.timeout(5000),
  });
  const { TaskARN: taskArn } = (await metadata.json()) as { TaskARN: string };
  if (!metadata.ok || !taskArn) throw Error("Missing task ARN");
  stage = "job_read";
  const rawJob = await get("inputs/" + role + "/" + id + ".json");
  stage = "job_validation";
  const job = work.parse(JSON.parse(rawJob));
  if (job.id !== id || role !== job.role) throw Error("Unexpected input");
  assertScope(job.story, job.issue);
  let input: Request;
  if (role !== "automation") input = request.parse(job);
  else {
    if (!job.story.criteria.length || !job.revision) throw Error("Missing QA handoff");
    stage = "snapshot_read";
    const source = await get("snapshots/" + job.revision + ".json");
    stage = "snapshot_validation";
    if (digest(source) !== job.snapshotHash) throw Error("Snapshot digest mismatch");
    const { revision, files } = JSON.parse(source);
    if (revision !== job.revision || !Object.keys(files).length) throw Error("Invalid snapshot");
    input = request.parse({ ...job, files });
  }
  let usage;
  stage = "model";
  const result = await execute(input, env.OPENAI_MODEL, undefined, (value) => {
    usage = value;
  });
  stage = "output_validation";
  if (input.role === "qa") checkMatrix(input.story, matrix.parse(result), {});
  if (input.role === "automation" && !blockedProposal.safeParse(result).success) checkPatch(job.issue, input.gaps, proposal.parse(result), input.files);
  const body = JSON.stringify({
    id,
    taskArn,
    role,
    issue: job.issue,
    revision: job.revision ?? null,
    result,
    usage,
  });
  if (Buffer.byteLength(body) > 512 * 1024) throw Error("Report too large");
  stage = "report_write";
  await storage.send(
    new PutObjectCommand({
      Bucket: env.BUCKET,
      Key: objectKey("reports", job),
      Tagging: objectTags,
      Body: body,
      ContentType: "application/json",
      ChecksumSHA256: Buffer.from(digest(body), "hex").toString("base64"),
      IfNoneMatch: "*",
    }),
  );
}

main().catch((error: unknown) => {
  console.error(JSON.stringify(workerFailure(stage, error, env)));
  process.exitCode = 1;
});
