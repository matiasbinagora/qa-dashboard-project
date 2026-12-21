import type { DynamoDBStreamEvent } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { z } from "zod";
import { publishJiraEvents } from "./jira-events";
import { syncQaNotice, syncReport } from "./jira-feedback";
import { pilotAllows } from "./protocol";
import { reportLink } from "./artifact-links";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const secrets = new SecretsManagerClient({});
const credentials = z.strictObject({ email: z.email(), token: z.string().min(1) });
const env = process.env;

export async function publish(event: DynamoDBStreamEvent) {
  try {
    await publishJiraEvents(event, env, {
      async read(id) {
        return (await db.send(new GetCommand({
          TableName: env.TABLE, Key: { id }, ConsistentRead: true,
        }))).Item;
      },
      async report(id, role) {
        const result = await s3.send(new GetObjectCommand({
          Bucket: env.BUCKET, Key: "reports/" + role + "/" + id + ".json",
        }));
        if (!result.Body || !result.ContentLength || result.ContentLength > 512 * 1024)
          throw Error("Invalid report size");
        return result.Body.transformToString();
      },
      async credentials(role) {
        const secret = await secrets.send(new GetSecretValueCommand({
          SecretId: role === "product" ? env.REFINEMENT_SECRET : env.QA_SECRET,
        }));
        return credentials.parse(JSON.parse(secret.SecretString ?? ""));
      },
      notice: syncQaNotice,
      async publish(issue, id, role, report, bot) {
        await syncReport(issue, id, role, report, {
          bot, publish: true, artifact: reportLink(env.BUCKET ?? "", role, id),
          current: async () => env.JIRA_FEEDBACK === "ON" && pilotAllows(issue, role, env),
        });
      },
    });
  } catch {
    throw Error("Jira report publication failed. Check Story state, the bot identity and delivery permissions.");
  }
}
