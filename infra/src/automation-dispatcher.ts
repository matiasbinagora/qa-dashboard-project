import type { DynamoDBStreamEvent } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import { dispatchAutomationEvents } from "./automation-events";
import { githubApi, githubAppCredentials, installationToken } from "./github-auth";
import { repo } from "./github";
import { readReviewParameter, reviewParameters } from "./review-parameters";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const env = process.env;

export async function dispatch(event: DynamoDBStreamEvent) {
  try {
    await dispatchAutomationEvents(event, env, {
      async read(id) {
        return (await db.send(new GetCommand({
          TableName: env.TABLE, Key: { id }, ConsistentRead: true,
        }))).Item;
      },
      async dispatch(issue, qaJobId) {
        const credentials = githubAppCredentials.parse(await readReviewParameter(reviewParameters.githubApp));
        const token = await installationToken(credentials, { actions: "write" });
        await githubApi(token, "repos/" + repo + "/actions/workflows/automation-review.yml/dispatches", {
          ref: "main",
          inputs: { issue, qa_job_id: qaJobId },
        });
      },
    });
  } catch {
    throw Error("QA review dispatch failed. Check GitHub App credentials and workflow access.");
  }
}
