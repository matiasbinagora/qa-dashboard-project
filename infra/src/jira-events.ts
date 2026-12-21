import type { DynamoDBStreamEvent } from "aws-lambda";
import { z } from "zod";
import { key } from "../../agents/contracts";
import { hash, pilotAllows, pilotEnabled, type PilotScope } from "./protocol";
import type { ScopedJiraBot } from "../../agents/jira";

type Role = "product" | "qa";
export type QaNoticeState = "pending" | "running" | "failed";
export interface JiraEventPorts {
  read(id: string): Promise<Record<string, unknown> | undefined>;
  report(id: string, role: Role): Promise<string>;
  credentials(role: Role): Promise<{ email: string; token: string }>;
  publish(issue: string, id: string, role: Role,
    evidence: { record: unknown; body: string }, bot: ScopedJiraBot): Promise<void>;
  notice(issue: string, id: string, state: QaNoticeState, record: unknown, bot: ScopedJiraBot): Promise<void>;
}
type Config = PilotScope & {
  JIRA_FEEDBACK?: string;
  BOT_IDS?: string;
  REVISION?: string;
  SNAPSHOT_HASH?: string;
};

export async function publishJiraEvents(event: DynamoDBStreamEvent, config: Config, ports: JiraEventPorts) {
  if (config.JIRA_FEEDBACK !== "ON" || !pilotEnabled(config)) return;
  const bots = z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)])
    .parse(config.BOT_IDS?.split(","));
  if (new Set(bots).size !== 3) throw Error("Expected distinct Jira bot identities");

  for (const item of event.Records) {
    const image = item.dynamodb?.NewImage;
    const role = image?.role?.S;
    const state = image?.state?.S;
    if (!image || (role !== "product" && role !== "qa")) continue;
    const issue = key.safeParse(image.issue?.S);
    if (!issue.success || !pilotAllows(issue.data, role, config)) continue;
    const notice = role === "qa" && (
      (state === "pending" && item.eventName === "INSERT") ||
      ((state === "running" || state === "failed") && item.eventName === "MODIFY")
    );
    const report = item.eventName === "MODIFY" && (state === "completed" || (role === "qa" && state === "blocked"));
    if (!notice && !report) continue;

    const id = hash.parse(image.id?.S);
    const record = await ports.read(id);
    if (!record || record.id !== id || record.role !== role || record.issue !== issue.data ||
      record.state !== state || (report && record.reportHash !== image.reportHash?.S) ||
      (role === "qa" && (record.revision !== config.REVISION || record.snapshotHash !== config.SNAPSHOT_HASH)))
      continue;

    const accountId = bots[role === "product" ? 0 : 1];
    if (notice) {
      await ports.notice(issue.data, id, state, record, { ...await ports.credentials(role), role, accountId });
      continue;
    }
    const body = await ports.report(id, role);
    await ports.publish(issue.data, id, role, { record, body },
      { ...await ports.credentials(role), role, accountId });
  }
}
