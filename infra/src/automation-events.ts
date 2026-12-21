import type { DynamoDBStreamEvent } from "aws-lambda";
import { z } from "zod";
import { key, sha } from "../../agents/contracts";
import { digest, hash } from "./protocol";

const automationRecord = z.object({
  id: hash,
  qaJobId: hash,
  issue: key,
  revision: sha,
  snapshotHash: hash,
  state: z.literal("completed"),
  role: z.literal("automation"),
  reportHash: hash,
});

export interface AutomationEventPorts {
  read(id: string): Promise<unknown>;
  dispatch(issue: string, qaJobId: string): Promise<void>;
}

export async function dispatchAutomationEvents(
  event: DynamoDBStreamEvent,
  config: NodeJS.ProcessEnv,
  ports: AutomationEventPorts,
) {
  if (config.AUTO_PUBLISH !== "ON" || config.ISSUE === "OFF") return;
  for (const record of event.Records) {
    const image = record.dynamodb?.NewImage;
    if (record.eventName !== "MODIFY" || !image || image.role?.S !== "automation" ||
      image.state?.S !== "completed") continue;
    const parsed = automationRecord.safeParse(Object.fromEntries(
      Object.entries(image).map(([name, attribute]) => [name, attribute.S]),
    ));
    if (!parsed.success) continue;
    const candidate = parsed.data;
    if (candidate.issue !== config.ISSUE || candidate.revision !== config.REVISION ||
      candidate.snapshotHash !== config.SNAPSHOT_HASH ||
      candidate.id !== digest(candidate.qaJobId + "/automation")) continue;
    const current = automationRecord.safeParse(await ports.read(candidate.id));
    if (!current.success || Object.entries(candidate).some(([name, value]) =>
      current.data[name as keyof typeof candidate] !== value)) continue;
    await ports.dispatch(candidate.issue, candidate.qaJobId);
  }
}
