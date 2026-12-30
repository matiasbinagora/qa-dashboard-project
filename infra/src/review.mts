import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { unmarshall } from "@aws-sdk/util-dynamodb";
import { z } from "zod";
import { isolatedChecks } from "../../agents/checks";
import { key, sha } from "../../agents/contracts";
import { reviewJira } from "../../agents/jira";
import { branch, git, snapshot } from "../../agents/repository";
import { dockerAgent } from "../../agents/runtime";
import { botLogin, openReview, remote, repo } from "./github";
import { botEmail, githubPublisher } from "./github-app";
import { githubAppCredentials, githubMainHead } from "./github-auth";
import { readReviewParameter, reviewParameters } from "./review-parameters";
import { digest, hash, pilotAllows } from "./protocol";
import { assessPair, publishProposal, review, type ReviewPorts } from "./publication";
import { syncReport } from "./jira-feedback";
import { reportLink, revisionLink } from "./artifact-links";

function command(tool: string, ...args: string[]) {
  return execFileSync(tool, args, {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
const aws = (...args: string[]) =>
  command(
    "aws",
    ...(process.env.GITHUB_ACTIONS === "true" ? [] : ["--profile", "default"]),
    "--region",
    "us-east-1",
    "--no-cli-pager",
    "--output",
    "json",
    ...args,
  );
async function mainHead(stage: string, workflowToken?: string) {
  if (!workflowToken) return sha.parse(git(["ls-remote", remote, "refs/heads/main"]).split("\t")[0]);
  console.log("Checking the GitHub main ref:", stage);
  return githubMainHead(workflowToken);
}

function stackInputs(
  issue: string,
  { automated = false, role = "qa" }: { automated?: boolean; role?: "qa" | "product" } = {},
) {
  const stack = JSON.parse(aws("cloudformation", "describe-stacks", "--stack-name", "DaymarkPilot"))
    .Stacks[0];
  const lookup = (name: string) =>
    z
      .string()
      .min(1)
      .parse(stack.Outputs.find((row: { OutputKey: string }) => row.OutputKey === name)?.OutputValue);
  const param = (name: string) =>
    stack.Parameters.find((row: { ParameterKey: string }) => row.ParameterKey === name)?.ParameterValue;
  if (
    !["CREATE_COMPLETE", "UPDATE_COMPLETE"].includes(stack.StackStatus) ||
    !pilotAllows(issue, role, {
      ISSUE: param("PilotIssue"),
      REFINEMENT_BY_LABEL: param("RefinementByLabel"),
      QA_BY_LABEL: param("QaByLabel"),
    }) ||
    (automated && param("AutoPublish") !== "ON") ||
    !stack.Tags.some((t: { Key: string; Value: string }) => t.Key === "Project" && t.Value === "qa-dashboard")
  )
    throw Error("Stack is not ready for this Story");
  return {
    table: lookup("JournalTable"),
    bucket: lookup("EvidenceBucket"),
    revision: sha.parse(param("Revision")),
    snapshotHash: hash.parse(param("SnapshotHash")),
    botIds: param("BotIds"),
    model: z.string().min(1).parse(param("Model")),
  };
}

function evidence(stack: ReturnType<typeof stackInputs>, id: string, role: "qa" | "automation" | "product") {
  const response = JSON.parse(
    aws(
      "dynamodb",
      "get-item",
      "--consistent-read",
      "--table-name",
      stack.table,
      "--key",
      JSON.stringify({ id: { S: id } }),
    ),
  );
  if (!response.Item) throw Error("Missing job");
  const record = unmarshall(response.Item);
  if (role !== "product" && (record.snapshotHash !== stack.snapshotHash || record.revision !== stack.revision))
    throw Error("Job does not match the selected snapshot");
  const body = aws(
    "s3",
    "cp",
    "s3://" + stack.bucket + "/reports/" + role + "/" + id + ".json",
    "-",
    "--only-show-errors",
  );
  return { record, body };
}

async function main() {
  const { values } = parseArgs({
    options: {
      issue: { type: "string" },
      qa: { type: "string" },
      repair: { type: "boolean" },
      publish: { type: "boolean" },
      product: { type: "boolean" },
      "qa-comment": { type: "boolean" },
      reply: { type: "string" },
      automated: { type: "boolean" },
      "proposal-only": { type: "boolean" },
    },
  });
  const issue = key.parse(values.issue);
  if (values.automated && (process.env.GITHUB_ACTIONS !== "true" ||
    !values.publish || values.product || values["qa-comment"] || values.reply))
    throw Error("Automated review only supports test proposal publication");
  const proposalOnly = values["proposal-only"] === true;
  if (proposalOnly && (!values.automated || values.repair))
    throw Error("Proposal-only publication requires automated mode without repair");
  const workflowToken = values.automated ? z.string().min(1).parse(process.env.DAYMARK_WORKFLOW_TOKEN) : undefined;
  if (values.product && values["qa-comment"]) throw Error("Select one Jira report role");
  if (values.reply && (!values.product || !values.publish || !/^\d{1,20}$/.test(values.reply)))
    throw Error("Use a Jira comment ID with --product and --publish");
  if (values.product || values["qa-comment"]) {
    if (values.repair || (values.product && values.qa)) throw Error("Unexpected report options");
    const role = values.product ? "product" : "qa";
    const jobId = values.product ? digest(issue + "/created") : hash.parse(values.qa);
    const stack = stackInputs(issue, { role });
    const result = await syncReport(issue, jobId, role, evidence(stack, jobId, role), {
      publish: values.publish ?? false,
      artifact: reportLink(stack.bucket, role, jobId),
      reply: values.reply,
      current: async () => {
        const live = stackInputs(issue, { role });
        return live.table === stack.table && live.bucket === stack.bucket &&
          live.revision === stack.revision && live.snapshotHash === stack.snapshotHash;
      },
    });
    console.log(JSON.stringify(result));
    return;
  }
  const id = hash.parse(values.qa);
  if (git(["remote", "get-url", "origin"]) !== remote) throw Error("Unexpected repository");
  const stack = stackInputs(issue, { automated: values.automated });
  const base = stack.revision;
  const pair = assessPair(
    issue,
    id,
    await snapshot(base),
    evidence(stack, id, "qa"),
    evidence(stack, digest(id + "/automation"), "automation"),
  );
  console.log("Verified both reports and Git snapshot for", issue, base);
  if ((await mainHead("after loading evidence", workflowToken)) !== base) throw Error("Stale snapshot. Run QA again on current main.");
  const jira = await reviewJira(pair.story, "automation", values.automated ? {
    ...z.strictObject({ email: z.email(), token: z.string().min(1) })
      .parse(await readReviewParameter(reviewParameters.jiraTestAuthor)),
    role: "automation",
    accountId: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)])
      .parse(stack.botIds?.split(","))[2],
  } : undefined);
  const artifacts = [
    revisionLink(base), reportLink(stack.bucket, "qa", id),
    reportLink(stack.bucket, "automation", digest(id + "/automation")),
  ];
  if (values.automated) {
    const runId = z.string().regex(/^\d+$/).parse(process.env.GITHUB_RUN_ID);
    artifacts.push({ label: "Workflow run", href: "https://github.com/" + repo + "/actions/runs/" + runId });
  }
  const objects = git(["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
  const timestamp = git(["show", "-s", "--format=%cI", base]);
  const ref = "qa/" + issue + "-" + id.slice(0, 16);
  const dir = mkdtempSync(join(tmpdir(), "daymark-review-"));
  try {
    git(["init", "--bare", "--quiet", dir]);
    // Stable commit identity permits reconciliation after an interrupted push.
    Object.assign(process.env, {
      GIT_DIR: dir,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
      GIT_AUTHOR_NAME: botLogin,
      GIT_AUTHOR_EMAIL: botEmail,
      GIT_AUTHOR_DATE: timestamp,
      GIT_COMMITTER_NAME: botLogin,
      GIT_COMMITTER_EMAIL: botEmail,
      GIT_COMMITTER_DATE: timestamp,
    });
    const ports: ReviewPorts = {
      current: async (stage) => {
        const current = stackInputs(issue, { automated: values.automated });
        return (
          current.revision === base &&
          current.snapshotHash === stack.snapshotHash &&
          current.table === stack.table &&
          current.bucket === stack.bucket &&
          current.botIds === stack.botIds &&
          current.model === stack.model &&
          (await mainHead(stage, workflowToken)) === base &&
          (await jira.current())
        );
      },
      candidate: (changes) => branch(issue, base, changes),
      checks: isolatedChecks,
      repair: values.repair
        ? ({ gaps, previous, failedSuites }) => {
            console.log("Attempting one repair for", issue, failedSuites.join(", "));
            const model = values.automated ? {
              model: stack.model,
              apiKey: z.string().min(1).parse(JSON.parse(aws(
                "secretsmanager", "get-secret-value", "--secret-id", "daymark/openai",
                "--query", "SecretString",
              ))),
            } : undefined;
            return dockerAgent({
              role: "automation",
              story: pair.story,
              revision: base,
              files: pair.files,
              gaps,
              repair: { previous, failedSuites, resetScript: git(["show", base + ":scripts/reset.mjs"]) },
            }, model);
          }
        : undefined,
      publish: async (head, summary) => {
        console.log(proposalOnly ? "Publishing an unexecuted test proposal for" : "All isolated checks passed for",
          issue, head);
        const credentials = values.automated
          ? githubAppCredentials.parse(await readReviewParameter(reviewParameters.githubApp))
          : undefined;
        return openReview(issue, base, head, ref, summary, git, await githubPublisher(credentials), artifacts,
          proposalOnly ? "not-run" : "verified");
      },
      comment: async (title, publication) => {
        if (publication) await jira.comment(
          { title, sections: [{ heading: "Validation status", items: publication.summary.split("\n") }],
            links: [{ label: "Review the pull request", href: publication.url }, ...artifacts] },
          "Daymark review " + id + " " + digest(publication.url),
        );
      },
    };
    const result = proposalOnly ? await publishProposal(pair, ports) : await review(pair, ports, values.publish);
    console.log(JSON.stringify(result));
    if (result.state === "blocked") process.exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  // Avoid logging subprocess output, raw model responses and Jira payloads.
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
  const transport = cause?.name === "TimeoutError" ? "TimeoutError" :
    z.enum(["ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT",
      "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"])
      .safeParse((cause?.cause as NodeJS.ErrnoException | undefined)?.code).data;
  console.error(
    error instanceof Error && !(error instanceof z.ZodError) && !("cmd" in error)
      ? error.message + (transport ? " (" + transport + ")" : "")
      : "Review failed. Check inputs, prerequisites and credentials.",
  );
  process.exitCode = 1;
});
