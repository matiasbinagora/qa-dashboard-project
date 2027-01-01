import { z } from "zod";
import { readStoryContext } from "../../agents/jira";
import type { APIGatewayProxyEventV2, DynamoDBStreamEvent, SQSEvent } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import {
  ECSClient,
  RunTaskCommand,
  StopTaskCommand,
  DescribeTasksCommand,
  type Task,
} from "@aws-sdk/client-ecs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import {
  assess,
  digest,
  eventJob,
  pilotEnabled,
  hash,
  objectKey,
  objectTags,
  project,
  valid,
  work,
  type Job,
  type Work,
} from "./protocol";

export const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const ecs = new ECSClient({});
export const s3 = new S3Client({});
export const sqs = new SQSClient({});
export const secrets = new SecretsManagerClient({});
const env = process.env;
const table = () => ({ TableName: env.TABLE! });
const now = () => Math.floor(Date.now() / 1000);
const expires = () => now() + 30 * 86400;
const newItem = (item: object) => ({
  Put: {
    ...table(),
    Item: item,
    ConditionExpression: "attribute_not_exists(id)",
  },
});
const jiraCredential = z.strictObject({ email: z.email(), token: z.string().min(1) });

async function withJiraContext(job: Work) {
  if (job.role === "automation") return job;
  const secret = job.role === "product" ? env.REFINEMENT_SECRET : env.QA_SECRET;
  if (!secret) return job;
  try {
    const value = await secrets.send(new GetSecretValueCommand({ SecretId: secret }));
    const botIds = env.BOT_IDS?.split(",").map(id => id.trim());
    const accountId = z.string().min(1).parse(botIds?.[job.role === "product" ? 0 : 1]);
    const story = await readStoryContext(job.story, {
      ...jiraCredential.parse(JSON.parse(value.SecretString ?? "")), role: job.role, accountId,
    }, botIds);
    return { ...job, story };
  } catch {
    console.warn("Jira context unavailable", job.issue, job.role);
    return { ...job, story: {
      ...job.story,
      references: [{ reference: "Jira comments and links", evidence: "Content unavailable for this review." }],
    } };
  }
}

const pending = (job: Work, qaJobId?: string) =>
  newItem({ ...job, ...(qaJobId ? { qaJobId } : {}), state: "pending", created: now() });
async function read(id: string) {
  return (await db.send(new GetCommand({ ...table(), Key: { id }, ConsistentRead: true }))).Item;
}

export async function ingress(event: Pick<APIGatewayProxyEventV2, "body" | "headers" | "isBase64Encoded">) {
  if (!pilotEnabled(env)) return { statusCode: 503 };
  const raw = Buffer.from(event.body ?? "", event.isBase64Encoded ? "base64" : "utf8");
  if (raw.length > 96 * 1024) return { statusCode: 413 };
  const signature = event.headers["x-hub-signature"] ?? "";
  const delivery = event.headers["x-atlassian-webhook-identifier"]?.trim();
  if (!delivery || delivery.length > 255) return { statusCode: 400 };
  if (!/^sha256=[a-f0-9]{64}$/i.test(signature)) return { statusCode: 401 };
  const secret = await secrets.send(new GetSecretValueCommand({ SecretId: env.WEBHOOK_SECRET }));
  if (!valid(raw, signature, secret.SecretString ?? "")) return { statusCode: 401 };
  let data: unknown;
  try {
    data = JSON.parse(raw.toString("utf8"));
  } catch {
    return { statusCode: 400 };
  }
  const job = eventJob(data, env);
  if (!job) return { statusCode: 204 };
  const id = "receipt/" + digest(delivery);
  const enriched = await withJiraContext(job);
  try {
    await db.send(
      new TransactWriteCommand({
        TransactItems: [
          newItem({ id, job: job.id, payloadHash: digest(raw), expires: expires() }),
          pending(enriched),
        ],
      }),
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === "TransactionCanceledException" &&
      ((await read(id)) || (await read(job.id)))
    )
      return { statusCode: 200 };
    throw error;
  }
  return { statusCode: 202 };
}

export async function forward(event: DynamoDBStreamEvent) {
  for (const record of event.Records) {
    const image = record.dynamodb?.NewImage;
    if (record.eventName !== "INSERT" || image?.state?.S !== "pending") continue;
    const id = hash.parse(image.id.S);
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: env.QUEUE,
        MessageGroupId: image.issue.S,
        MessageDeduplicationId: id,
        MessageBody: id,
      }),
    );
  }
}

const lock = (job: Job) => ({ id: "lock/" + job.issue });
export async function dispatch(event: SQSEvent) {
  for (const message of event.Records) await launch(hash.parse(message.body));
}
async function launch(id: string) {
  const job = (await read(id)) as Job | undefined;
  if (!job || !["pending", "launching"].includes(job.state)) return;
  if (job.state === "pending") {
    const definition = env["TASK_" + job.role]!;
    const started = now();
    // Claim the Story and one non-refundable launch credit before calling ECS.
    await db.send(
      new TransactWriteCommand({
        TransactItems: [
          newItem({ ...lock(job), owner: id }),
          {
            Update: {
              ...table(),
              Key: { id: "meter" },
              UpdateExpression: "ADD launches :one",
              ConditionExpression: "attribute_not_exists(launches) OR launches < :limit",
              ExpressionAttributeValues: { ":one": 1, ":limit": Number(env.MAX_LAUNCHES) },
            },
          },
          {
            Update: {
              ...table(),
              Key: { id },
              ConditionExpression: "#s = :pending",
              UpdateExpression: "SET #s = :launching, #start = :now, taskDefinition = :definition",
              ExpressionAttributeNames: { "#s": "state", "#start": "started" },
              ExpressionAttributeValues: {
                ":pending": "pending",
                ":launching": "launching",
                ":now": started,
                ":definition": definition,
              },
            },
          },
        ],
      }),
    );
    console.log(JSON.stringify({
      event: "daymark.job.state", state: "admitted", role: job.role, issue: job.issue, jobId: id,
    }));
    Object.assign(job, { started, taskDefinition: definition, state: "launching" });
  }
  // Never reissue an ambiguous launch indefinitely. Quarantine it with its lock intact.
  if (!job.started || now() - job.started > 900) throw Error("Unresolved ECS launch");
  await s3.send(
    new PutObjectCommand({
      Bucket: env.BUCKET,
      Key: objectKey("inputs", job),
      Tagging: objectTags,
      Body: JSON.stringify(work.parse(job)),
      ContentType: "application/json",
    }),
  );
  const response = await ecs.send(
    new RunTaskCommand({
      cluster: env.CLUSTER,
      taskDefinition: job.taskDefinition,
      count: 1,
      launchType: "FARGATE",
      tags: [
        { key: "Project", value: project },
        { key: "Account", value: env.ACCOUNT_TAG },
        { key: "STAGE", value: env.STAGE_TAG },
      ],
      startedBy: id.slice(0, 32),
      clientToken: id,
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: env.SUBNETS!.split(","),
          securityGroups: [env.SG!],
          assignPublicIp: "ENABLED",
        },
      },
      overrides: { containerOverrides: [{ name: "agent", environment: [{ name: "JOB_ID", value: id }] }] },
    }),
  );
  const taskArn = response.tasks?.[0]?.taskArn;
  if (!taskArn) {
    if (response.failures?.length) return finish(job, "failed");
    throw Error("Missing task identity");
  }
  await db.send(
    new UpdateCommand({
      ...table(),
      Key: { id },
      ConditionExpression: "#s = :launching",
      UpdateExpression: "SET #s = :running, taskArn = :arn",
      ExpressionAttributeNames: { "#s": "state" },
      ExpressionAttributeValues: {
        ":launching": "launching",
        ":running": "running",
        ":arn": taskArn,
      },
    }),
  );
}

async function finish(job: Job, state: "completed" | "blocked" | "failed", reportHash?: string, next?: Work) {
  const finished = now();
  await db.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            ...table(),
            Key: { id: job.id },
            ConditionExpression: job.taskArn
              ? "#s = :before AND taskArn = :arn"
              : "#s = :before AND attribute_not_exists(taskArn)",
            UpdateExpression: "SET #s = :after, #finish = :now, #ttl = :ttl, reportHash = :hash",
            ExpressionAttributeNames: { "#s": "state", "#finish": "finished", "#ttl": "expires" },
            ExpressionAttributeValues: {
              ":before": job.state,
              ":after": state,
              ":now": finished,
              ":ttl": expires(),
              ":hash": reportHash ?? null,
              ...(job.taskArn ? { ":arn": job.taskArn } : {}),
            },
          },
        },
        {
          Delete: {
            ...table(),
            Key: lock(job),
            ConditionExpression: "#owner = :id",
            ExpressionAttributeNames: { "#owner": "owner" },
            ExpressionAttributeValues: { ":id": job.id },
          },
        },
        ...(next ? [pending(next, job.id)] : []),
      ],
    }),
  );
  console.log(JSON.stringify({
    event: "daymark.job.state", state, role: job.role, issue: job.issue, jobId: job.id,
    ...(job.started === undefined ? {} : { durationSeconds: Math.max(0, finished - job.started) }),
  }));
}

export async function stopped(job: Job, task: Task) {
  if (
    job.state !== "running" ||
    task.taskArn !== job.taskArn ||
    task.clusterArn !== env.CLUSTER ||
    task.startedBy !== job.id.slice(0, 32) ||
    task.taskDefinitionArn !== job.taskDefinition ||
    task.lastStatus !== "STOPPED"
  )
    return;
  if (
    task.stopCode !== "EssentialContainerExited" ||
    task.containers?.find((c) => c.name === "agent")?.exitCode !== 0
  )
    return finish(job, "failed");
  const response = await s3
    .send(
      new GetObjectCommand({ Bucket: env.BUCKET, Key: objectKey("reports", job), ChecksumMode: "ENABLED" }),
    )
    .catch((error) => {
      if (error.name === "NoSuchKey") return undefined;
      throw error;
    });
  if (!response?.Body || !response.ContentLength || response.ContentLength > 512 * 1024)
    return finish(job, "failed");
  const body = await response.Body.transformToString();
  const checksum = digest(body);
  if (Buffer.from(checksum, "hex").toString("base64") !== response.ChecksumSHA256)
    return finish(job, "failed");
  let outcome;
  try {
    outcome = assess(job, body);
  } catch {
    return finish(job, "failed");
  }
  return finish(job, outcome.state, checksum, "next" in outcome ? outcome.next : undefined);
}

export async function results(event: { detail?: Task }) {
  const task = event.detail;
  if (task?.taskArn) {
    const id = task.overrides?.containerOverrides
      ?.find((c) => c.name === "agent")
      ?.environment?.find((v) => v.name === "JOB_ID")?.value;
    if (!hash.safeParse(id).success) return;
    const job = (await read(id!)) as Job | undefined;
    if (job) await stopped(job, task);
    return;
  }
  const launchLimit = Number(env.MAX_LAUNCHES);
  // A failed monitoring read must not prevent job reconciliation.
  const capacity = await read("meter").then(
    item => {
      const launchesUsed = item?.launches ?? 0;
      return { launchesUsed, launchesAvailable: Math.max(0, launchLimit - launchesUsed) };
    },
    () => ({ meterStatus: "unavailable" }),
  );
  console.log(JSON.stringify({ event: "daymark.pilot.capacity", launchLimit, ...capacity }));

  // The small, launch-capped pilot can scan the journal. A missed STOPPED event
  // or a task finishing before its ARN is recorded is recovered here.
  let cursor: Record<string, string> | undefined;
  do {
    const page = await db.send(
      new ScanCommand({
        ...table(),
        ExclusiveStartKey: cursor,
        FilterExpression: "#s IN (:running,:launching)",
        ExpressionAttributeNames: { "#s": "state" },
        ExpressionAttributeValues: { ":running": "running", ":launching": "launching" },
      }),
    );
    cursor = page.LastEvaluatedKey;
    for (const job of (page.Items ?? []) as Job[]) {
      if (job.state === "launching") {
        if (now() - job.started! > 900) throw Error("Unresolved ECS launch");
        continue; // SQS owns launch retries.
      }
      const result = await ecs.send(
        new DescribeTasksCommand({ cluster: env.CLUSTER, tasks: [job.taskArn!] }),
      );
      const current = result.tasks?.[0];
      if (!current) throw Error("Task cannot be reconciled");
      if (current.lastStatus === "STOPPED") await stopped(job, current);
      else if (now() - job.started! > 600)
        await ecs.send(
          new StopTaskCommand({ cluster: env.CLUSTER, task: job.taskArn, reason: "Pilot runtime limit" }),
        );
    }
  } while (cursor);
}
