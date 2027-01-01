import type { DynamoDBStreamEvent } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { z } from "zod";
import { blockedProposal, sha, type Story } from "../../agents/contracts";
import { reviewJira } from "../../agents/jira";
import { reportLink, revisionLink } from "./artifact-links";
import { publishAutomationEvents } from "./automation-events";
import { publishDirectProposal, readAutomationReport } from "./direct-proposal";
import { githubApi, githubAppCredentials, installationToken } from "./github-auth";
import { assess, digest, hash, objectKey, work } from "./protocol";
import { readReviewParameter, reviewParameters } from "./review-parameters";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const storage = new S3Client({});
const env = process.env;

async function testAuthorJira(story: Story) {
  const credentials = z.strictObject({ email: z.email(), token: z.string().min(1) })
    .parse(await readReviewParameter(reviewParameters.jiraTestAuthor));
  const accountId = z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)])
    .parse(env.BOT_IDS?.split(","))[2];
  return reviewJira(story, "automation", { ...credentials, role: "automation", accountId });
}

async function storedReport(path: string) {
  const response = await storage.send(new GetObjectCommand({ Bucket: env.BUCKET, Key: path }));
  if (!response.Body || !response.ContentLength || response.ContentLength > 512 * 1024)
    throw Error("Invalid Automation report size");
  return response.Body.transformToString();
}

export async function publish(event: DynamoDBStreamEvent) {
  let stage = "journal";
  try {
    await publishAutomationEvents(event, env, {
      async read(id) {
        return (await db.send(new GetCommand({
          TableName: env.TABLE, Key: { id }, ConsistentRead: true,
        }))).Item;
      },
      async publish(record) {
        stage = "report";
        const bucket = env.BUCKET ?? "";
        if (z.object({ state: z.literal("blocked") }).safeParse(record).success) {
          const blocked = work.extend({
            state: z.literal("blocked"), role: z.literal("automation"), revision: sha,
            qaJobId: hash, taskArn: z.string().min(1), reportHash: hash,
          }).parse(record);
          const body = await storedReport(objectKey("reports", blocked));
          if (digest(body) !== blocked.reportHash || assess(blocked, body).state !== "blocked")
            throw Error("Unexpected blocked report");
          const report = blockedProposal.parse(JSON.parse(body).result);
          stage = "jira_comment";
          const jira = await testAuthorJira(blocked.story);
          await jira.proposalComment({
            title: "Test authoring blocked",
            sections: [{ heading: "Open questions", items: report.blockers }],
            links: [reportLink(bucket, "automation", blocked.id)],
          }, "Daymark author blocked " + blocked.id);
          return;
        }
        const { job, changes } = await readAutomationReport(record, storedReport);
        const links = [
          revisionLink(job.revision), reportLink(bucket, "qa", job.qaJobId), reportLink(bucket, "automation", job.id),
        ];
        stage = "github_auth";
        const credentials = githubAppCredentials.parse(await readReviewParameter(reviewParameters.githubApp));
        const token = await installationToken(credentials, { contents: "write", pull_requests: "write" });
        stage = "github_publication";
        const url = await publishDirectProposal(job, changes, links,
          (path, body, allowMissing) => githubApi(token, path, body, allowMissing));
        if (!url || env.JIRA_FEEDBACK !== "ON") return;

        stage = "jira_comment";
        const jira = await testAuthorJira(job.story);
        await jira.proposalComment({
          title: "Test proposal ready for manual review",
          sections: [{ items: ["Review the assertions and run the relevant test suites before merging."] }],
          links: [{ label: "Review the pull request", href: url }, ...links],
        }, "Daymark review " + job.qaJobId + " " + digest(url));
      },
    });
  } catch {
    // Stream retries can resume publication from the existing branch or PR.
    throw Error("Direct test proposal publication failed at " + stage);
  }
}
