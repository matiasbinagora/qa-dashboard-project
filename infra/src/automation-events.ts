import type { DynamoDBStreamEvent } from "aws-lambda";
import { z } from "zod";
import { key, sha } from "../../agents/contracts";
import { digest, hash, pilotAllows } from "./protocol";

const automationRecord = z.object({
  id: hash,
  qaJobId: hash,
  issue: key,
  revision: sha,
  snapshotHash: hash,
  state: z.enum(["completed", "blocked"]),
  role: z.literal("automation"),
  reportHash: hash,
});

export interface AutomationEventPorts {
  read(id: string): Promise<unknown>;
  publish(record: unknown): Promise<void>;
}

export async function publishAutomationEvents(
  event: DynamoDBStreamEvent,
  config: NodeJS.ProcessEnv,
  ports: AutomationEventPorts,
) {
  if (config.AUTO_PUBLISH !== "ON" && config.JIRA_FEEDBACK !== "ON") return;
  for (const record of event.Records) {
    const image = record.dynamodb?.NewImage;
    if (record.eventName !== "MODIFY" || !image || image.role?.S !== "automation") continue;
    const parsed = automationRecord.safeParse(Object.fromEntries(
      Object.entries(image).map(([name, attribute]) => [name, attribute.S]),
    ));
    if (!parsed.success) continue;
    const candidate = parsed.data;
    if (candidate.state === "completed" ? config.AUTO_PUBLISH !== "ON" : config.JIRA_FEEDBACK !== "ON")
      continue;
    if (!pilotAllows(candidate.issue, "qa", config) || candidate.revision !== config.REVISION ||
      candidate.snapshotHash !== config.SNAPSHOT_HASH ||
      candidate.id !== digest(candidate.qaJobId + "/automation")) continue;
    const job = await ports.read(candidate.id);
    const current = automationRecord.safeParse(job);
    if (!current.success || Object.entries(candidate).some(([name, value]) =>
      current.data[name as keyof typeof candidate] !== value)) continue;
    await ports.publish(job);
  }
}
