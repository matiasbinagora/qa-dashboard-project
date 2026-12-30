# Daymark on AWS

DaymarkPilot runs the Jira-to-GitHub pilot in AWS. A fresh stack defaults to intake switched off. Synthesis works offline from Jira and OpenAI.

## Reproduce the review

From the repository root, with Node 22 installed through nvm, run the following.

```bash
nvm use
npm ci
npm --prefix infra ci
npm --prefix infra run check
```

Review `infra/cdk.out/DaymarkPilot.template.json` and `DaymarkPilot.assets.json` together. CDK uses the bootstrap bucket and ECR repository for the Lambda bundle and two Linux x86-64 image assets. The template alone lacks the assets. Build contexts use an explicit list in [assets.ts](src/assets.ts). Update that list if Daymark starts importing another file. The ignored assembly and snapshots can contain project source.

With Docker running, `npm --prefix infra run smoke` builds the staged images. Each SDK role runs read-only against simulated ECS metadata, S3 and OpenAI responses on loopback. The test checks the report contents and checksum. A separate Next.js container shares a network namespace with temporary PostgreSQL and verifies the seeded page. Runtime containers have no external network access. The build needs package registry access. No containers need the host Docker socket.

Optional validation with `cfn-lint --non-zero-exit-code error -r us-east-1 -t infra/cdk.out/DaymarkPilot.template.json` reports four W3005 warnings for explicit Lambda-to-role dependencies that CDK also expresses via GetAtt.

## Identifying pilot resources

Filter by `Project=qa-dashboard` in the target account and region. The approved development allocation is `Account=Labs` and `STAGE=dev`. These case-sensitive keys must be present at creation time under the organization's policies. The Account tag is a cost allocation label, separate from the AWS account ID.

CDK reads `accountTag` and `stageTag` from `infra/cdk.json` and applies all three tags to DaymarkPilot and every resource that supports CloudFormation tags. Before targeting another environment, confirm its allocation and synthesize a fresh assembly with the approved context. The current template has 53 taggable resources. The remaining 26 are inline policies, permissions, routes, integrations and network associations. Use the CloudFormation Resources tab to find those entries and check the retained bucket and table before cleanup.

The dispatcher tags each Fargate task when it starts. Inputs and reports also carry the S3 object tag. For resources created outside this stack, use the following options with the approved deployment commands.

| Operation | Tag option |
| --- | --- |
| Start the demo with `aws ecs run-task` | `--propagate-tags TASK_DEFINITION` |
| Create either pilot secret | `--tags Key=Project,Value=qa-dashboard Key=Account,Value=Labs Key=STAGE,Value=dev` |
| Upload a reviewed snapshot with `aws s3api put-object` | `--tagging Project=qa-dashboard` |

Keep the shared CDKToolkit stack, repository and staging bucket separate. New CDK image tags start with `qa-dashboard-` and deployment object keys start with `qa-dashboard/`. These prefixes identify assets inside shared containers. For version-specific S3 object tags, use the exact keys in `DaymarkPilot.assets.json` and preserve any existing tags when adding `Project=qa-dashboard`. Check downstream references before deleting a shared asset.

## Event and evidence flow

```mermaid
flowchart LR
    Jira --> API[API Gateway and intake Lambda]
    API --> Journal[DynamoDB journal and launch meter]
    Journal --> Forward[Stream forwarder]
    Forward --> Queue[SQS work queue]
    Queue --> Dispatch[Dispatch Lambda]
    Dispatch --> Workers[ECS Fargate agents]
    Workers --> S3[Private S3 evidence]
    Workers --> Results[Results Lambda via EventBridge]
    S3 --> Results
    Results --> Journal
    Journal --> Feedback[Jira feedback Lambda]
    Feedback --> Jira
    Journal --> Review[Automation dispatcher]
    Review --> Actions[GitHub Actions]
    Actions --> PR[GitHub PR]
    Actions --> Jira
    Dispatch -. job events .-> CloudWatch[CloudWatch operations dashboard]
    Results -. job events and capacity .-> CloudWatch
    Queue -. queue metrics .-> CloudWatch
```

1. API Gateway accepts `POST /api/jira/webhook`. The ingress function limits input to 96 KiB, verifies the HMAC over the raw body and requires the delivery identifier. The shared [classifier](../lib/pilot.ts) checks SCRUM, Story, `agent-pilot` and the `foundation` exclusion. Creation in To Do can run Product for the selected key or through the opt-in label mode. A transition to QA AUTOMATION by a user outside the bot list can run QA for the selected key.
2. A DynamoDB transaction records the hashed delivery identifier, payload digest and normalized pending job before HTTP 202. The semantic job ID covers the issue and creation or transition ID. An existing delivery or job returns 200. Unrelated events return 204. [DynamoDB Streams](https://docs.aws.amazon.com/lambda/latest/dg/with-ddb.html) forwards pending inserts to SQS FIFO with the Story as group and the job ID as deduplication key. Stream failures and queue failures have separate dead-letter queues.
3. Dispatch atomically takes the Story lock, charges a launch credit and pins the task definition. The job ID doubles as the [RunTask client token](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_RunTask.html). Only the job ID is passed in the container override. The dispatcher records the returned task ARN separately. A retry after a lost response reuses the launch token. Never delete a lock merely because a message became visible again.
4. Three Fargate definitions reuse [the SDK roles](../agents/roles.ts). Product proposes a refinement. QA maps numbered criteria to coverage in a pinned snapshot. Automation receives confirmed gaps only after a successful, unblocked QA report. The worker validates proposed paths and test shape. It never executes model output. Inputs come from signed Story fields, without comment history. The optional Codex review is disabled.
5. [ECS task events](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_task_events.html) drive completion. Results checks the cluster, ARN, definition, launch identity, stop reason, exit code, S3 SHA-256, report schema, issue, role and revision. A single transaction records the terminal state, releases the owned lock and optionally creates the automation job. `completed` means a validated role report. It does not certify passing tests or change Jira.
6. Every five minutes reconciliation scans the small pilot journal, rechecks running tasks and requests a stop after ten minutes. Locks remain until terminal evidence arrives. A launch still unresolved after 15 minutes stays locked and raises a function error. Check the ECS launch history and DLQ before recovery. For larger workloads replace the scan with an index and isolate each tenant.

### QA handoff and SCRUM-15

QA returns one decision per acceptance criterion and applicable test level. The worker derives the report's `blockers` list from the rationale of each `blocked` row. This keeps the stored report format stable and prevents an independent list of coverage gaps from blocking Automation.

| QA result | Action |
| --- | --- |
| Implemented behavior with missing or partial tests | Send only the missing rows to Automation. |
| All applicable rows covered | Complete QA without launching Automation. |
| Ambiguous requirements, unimplemented behavior or insufficient evidence | Block the handoff, including any other missing rows. |

Historical reports with explicit blockers still stop the workflow. SCRUM-15 exposed this issue when QA listed the absence of a literal punctuation test as both a gap and a blocker. The regression suite uses a deterministic SDK model and exercises the AWS decision logic. It does not measure live model accuracy.

After deploying the reviewed worker, confirm the selected snapshot and launch credits. To repeat the pilot, use a fresh human transition into QA AUTOMATION for the authorized Story. Replaying the old transition is deduplicated. Confirm the new QA report, then check for an Automation report only if QA identified actionable gaps. A proposal still needs isolated test execution and review.

## Operator inputs for phase 6B

| Setting | Purpose |
| --- | --- |
| `PilotIssue` | Defaults to `OFF`. Set an exact SCRUM key for a single-Story pilot. Intake returns 503 when this setting and both label modes are `OFF`. |
| `RefinementByLabel` | Defaults to `OFF`. Set to `ON` to run Product for eligible Story creations across SCRUM without selecting each key in AWS. |
| `QaByLabel` | Defaults to `OFF`. Set to `ON` to run QA for eligible SCRUM Stories with `agent-pilot` after a human transition into QA AUTOMATION. Test Author and proposal publication use the Story key from the admitted QA job. |
| `BotIds` | Three distinct Jira account IDs separated by commas. |
| `Revision` and `SnapshotHash` | Trusted 40-character Git SHA and SHA-256 digest of its reviewed source snapshot. Both are required for QA. |
| `Model` | Defaults to `gpt-5.4-mini`. Confirm availability and spending authority before enabling. |
| `LaunchLimit` | Nine admitted agent launches per journal by default, configurable from 1 to 150. Failed launches consume credit. The meter has no automatic reset. |
| Secrets Manager | Provision `daymark/jira-webhook` and `daymark/openai` as separate raw secret strings in the selected account and region. Only secret names appear in CDK. |

Prepare the QA input locally with `npm --prefix infra run snapshot -- "$(git rev-parse HEAD)"` from a trusted, reviewed commit. The command reads committed Daymark source and test files and prints the file path and digest. Inspect the contents for confidential data before authorizing transfer. During deployment place that exact file under `snapshots/<revision>.json` in the evidence bucket. Use the printed hash as `SnapshotHash`. The task rejects a changed snapshot. A future trusted GitHub adapter should select the SHA and publish this object automatically.

### Boundaries and recovery

Agent task failures emit one structured `daymark.worker.failed` event in the role's CloudWatch log group. Filter by `jobId` from the journal. The event includes the role, failure stage and a bounded reason code. It does not include the source, Jira text, model response, credentials, exception message or stack trace. Use the stage to distinguish input and snapshot failures, provider failures, rejected output and S3 report writes. An unknown reason still identifies the stage. A failed task consumes its launch credit and publishes no coverage report.

Before increasing `LaunchLimit`, check the pending journal entries, the work queue and the dispatch failure queue. Raising the limit can release waiting work. If the intended job is in the failure queue, verify the Story, pinned snapshot and job ID before replaying only that job with its original Story group. Do not redrive the entire queue to retry a single Story.

- The VPC has two public subnets, no NAT gateway, no inbound rules on the task security group and outbound TCP 443. Each running task uses a public IPv4 address for outbound connectivity. This permits HTTPS to arbitrary destinations. Review egress controls before using sensitive repositories.
- S3 blocks public access, requires TLS and uses server-side encryption. Tasks can read their own role's input prefix and write their own report prefix. Only QA and Automation can read snapshots. Model credentials are injected by the ECS execution roles. The dispatcher can pass only the six agent task and execution roles. It cannot launch the demo.
- CloudWatch keeps logs for 14 days. Eight alarms cover Lambda errors and DLQ depth. Notification routing is pending. SQS uses managed encryption. Work expires after four days and DLQ entries after 14 days. The DynamoDB journal uses AWS-managed encryption. Receipts and terminal jobs expire after 30 days. S3 objects expire after 30 days. Stack deletion retains the bucket and table with their expiry policies, including unresolved jobs and locks until manual recovery. It removes the dashboard, stack log groups and queues. Account bootstrap assets and external secrets require separate cleanup.
- Pause Jira first, set `PilotIssue=OFF`, `RefinementByLabel=OFF` and `QaByLabel=OFF`, then drain or disable queued work. The intake switches leave admitted jobs intact. Verify task status and lock ownership before redriving dispatch failures. For stream failures inspect the failed record metadata and pending journal entries before requeuing the original job ID under its Story group. Keep the previous assembly, parameter values and images for rollback.
- Jira feedback and GitHub publication use dedicated bot identities and separate opt-in switches. Review the generated PR and its test evidence before merge, and move the Story to Done manually.

## Phase 6D — Review and publish a completed proposal

The operator runs this step on a trusted host with Docker. Fargate still writes reports only. No deployment, Jira transition or GitHub push occurs when the command is installed. The command handles one pair of completed QA and Automation jobs per invocation.

1. Use the current reviewed checkout of `matiasbinagora/qa-dashboard-project`. Fetch `main` and the commit selected in the stack. The two revisions must match. Keep the worktree clean.
2. Use AWS CLI profile `default` in `us-east-1` with read access to DaymarkPilot, its journal and report objects. Configure the three dedicated Jira bots, site and project in the root `.env`. Ensure the host can read the GitHub repository.
3. Find the successful QA job ID in the journal. Use its 64-character ID, not the webhook delivery or Automation ID. Confirm that the approved issue remains in QA AUTOMATION with the original description and labels.
4. From the repository root, set `ISSUE` and `QA_JOB_ID` in the shell and run the checks.

```bash
nvm use
npm ci
npm --prefix infra ci
git fetch origin main
docker pull postgres:16-alpine
docker build -f agents/Checks.Dockerfile -t daymark-checks:phase4 .
npm run pilot:review -- --issue "$ISSUE" --qa "$QA_JOB_ID"
```

The default command reads AWS, GitHub and Jira. It verifies the report hashes, task identities, eligible Story, linked job IDs, snapshot, applicable coverage and proposed test paths. It builds a temporary Git commit and runs the unit, integration and Playwright suites in disposable containers without external network access. A stale snapshot stops the command before execution. Retrieve new QA evidence for the revised source instead of changing the recorded revision.

| Option | Effect |
| --- | --- |
| No flags beyond the issue and job | Check the original proposal. Exit with a nonzero code if blocked. No model calls or publication. |
| `--repair` | Allow one additional model call when the checks fail only on identified, newly generated tests. Rebuild the model image first with `docker build -f agents/Dockerfile -t daymark-agent:phase4 .` and set `OPENAI_API_KEY` and `OPENAI_MODEL`. The call includes the approved snapshot, Story, failing test files, names of failed suites and reset script. Model usage is separate from Fargate launch credits. |
| `--publish` | Create a PR ready for review as `cli-qa-agent[bot]` after complete checks against the exact candidate. The Jira test author bot reports the review link and counts. Invalid inputs, stale evidence and failed checks abort before writing. |

For publication, install `cli-qa-agent` on `matiasbinagora/qa-dashboard-project` with read and write access to Contents and Pull requests. In the app settings, copy the numeric **App ID** and create or locate an active private key. Keep the PEM outside the checkout and readable only by the operator. Set `QA_GITHUB_APP_ID` to the App ID and `QA_GITHUB_APP_KEY_FILE` to the absolute PEM path in the publishing shell or local root `.env`. The publisher discovers the installation for the repository and requests a one-hour token scoped to that repository and those two write permissions. It uses the bot identity for the verified commit, branch push and PR creation. Keep the key on the trusted publishing host.

Combine the flags only when both actions are authorized. Each invocation starts from the AWS reports. A repaired candidate must pass the original scope checks and all suites again. The temporary repository is discarded. The remote branch is specific to the Story and QA job. A retry can reuse a PR opened by the bot for the identical commit while the PR is open. A branch or PR created with the previous publisher may conflict with the bot-attributed commit and requires operator review. The bot skips a matching comment it already posted. Run one publisher per job at a time.

Review the assertions and the diff before merging. This step cannot merge a PR, mark a Story Done, or override a genuine QA blocker. A changed or expired snapshot needs a fresh handoff. The original SCRUM-15 evidence predates the merged coverage and should now fail the revision check.

### Publish refinement and QA feedback in Jira

Use the same operator command and the existing Jira bot configuration. The AWS tasks still create reports. Run the appropriate command when its job reaches a terminal state. Omit `--publish` to verify the selected report without writing to Jira. For the Product stage, the Story must be in To Do and the stack must already select its key. If Jira assigned the key after the original creation event, use the approved signed replay to produce the Product report.

```bash
npm run pilot:review -- --issue "$ISSUE" --product --publish
npm run pilot:review -- --issue "$ISSUE" --product --reply "$JIRA_COMMENT_ID" --publish
npm run pilot:review -- --issue "$ISSUE" --qa "$QA_JOB_ID" --qa-comment --publish
```

- Refinement updates the description only while the Story matches the verified input and remains in To Do. The bot comments with numbered open questions or confirms that it has none.
- The reply command is an explicit model invocation. Use a human comment on the same Story that answers the published questions. Rebuild the local model image before using it. The command verifies the original refinement and rechecks the reply before updating the description. A completed reply is deduplicated. Additional refinement rounds require fresh evidence because the command is bound to the original refined description.
- QA publishes coverage and blockers through the QA bot. It accepts completed and blocked QA reports independently of any Automation job or pull request.

Test author comments link to the reviewed test proposal PR, analyzed GitHub revision and report objects. Refinement and QA comments use Jira sections, lists and named links. S3 links open the console and require the reader's existing AWS permissions. Report storage stays private.

The publisher pushes only a dedicated branch for the selected Story and job, then opens a PR ready for review. Direct pushes to the base branch are rejected. If GitHub fails after a branch is created, retry with the same job and checked commit to open or reuse its PR. Jira formatting can introduce blank lines, which the review comparison ignores while preserving text and line order. Run one publisher per job at a time.

### Publish agent progress and reports from AWS

The Jira Feedback Lambda listens for completed Product jobs and for queued, running and terminal QA jobs in DynamoDB Streams. On QA admission to the journal it posts **QA queued**. When the task launches, it updates that comment to **QA in progress**. When the job finishes, it edits the same bot-owned comment with verified coverage, blockers, or a failed-run notice. If processing has already moved past an earlier status, the next current event supplies the comment. The stable marker lets retries reuse the same comment and prevents a late progress event from replacing a terminal result.

The Lambda checks the Story against the enabled pilot scope, retrieves the current journal record, and reads S3 only for a completed or blocked report. It has no GitHub credentials or model key. QA events for other keys or a different snapshot are skipped. Grant the QA bot the Jira **Edit own comments** permission to update its progress comment.

Deploy with `JiraFeedback=OFF` initially. To enable the pilot, provision these two separate Secrets Manager secrets in the stack region. Each secret stores a JSON object with the bot's `email` and `token`. Apply all three project tags. Populate credentials through the AWS console or an approved secret input tool.

| Secret | Identity |
| --- | --- |
| `daymark/jira-refinement` | Refinement bot |
| `daymark/jira-qa` | QA bot |

Confirm `BotIds` lists Refinement, QA and Test Author in that order. The Lambda verifies the actual identity against the role before writing. After a controlled review, set `JiraFeedback=ON` and trigger a new job. To recover an earlier report, use the operator command instead of rerunning the agent.

### Run a label-based demo

1. Deploy `PilotIssue=OFF`, `RefinementByLabel=ON`, `QaByLabel=ON` and `JiraFeedback=ON`. Set `AutoPublish=ON` for automatic PRs once GitHub publication is configured. Pin a reviewed snapshot and confirm that the shared launch meter has capacity for the three agents.
2. Enable Jira's **Issue created** and **Issue updated** webhook events. Create a **Story** in **SCRUM** with status **To Do** and add `agent-pilot` in the creation form. A Story with `foundation` is ineligible. Refinement runs on creation and can update the description and post questions.
3. Confirm the acceptance criteria and move the Story through **In Progress** into **QA AUTOMATION**. QA uses the key in the signed Jira event and the stack's selected snapshot. When QA identifies an actionable coverage gap, Test Author uses that same Story and snapshot.

Reuse the same stack settings for subsequent Stories. Refresh the reviewed snapshot when you want QA to analyze a newer revision. Automatic proposal publication requires the selected revision to match GitHub `main`. Keep `QaByLabel=OFF` for a Refinement-only demo with `PilotIssue=OFF`.

Use the shared stream failure queue to inspect publication failures. Check whether the comment marker already exists and the Story still matches the job before retrying. The Product description update is recoverable when the expected description was already written. The two imported Jira secrets are external to CloudFormation and require independent cleanup.

Human replies still use the explicit comment-ID command. Connecting signed comment events will need to correlate a reply with the active refinement, verify the human author, deduplicate deliveries and limit model invocations.

### Publish Automation proposals from GitHub Actions

When a current Automation job completes, a dedicated DynamoDB Streams consumer re-reads the journal record, verifies its parent QA job ID and dispatches the `Daymark automation review` workflow on `main`. It sends only the Story key and parent QA job ID. By default, GitHub Actions validates the reports, current Story, snapshot and proposed test files, then `cli-qa-agent[bot]` opens a PR ready for review without executing the candidate. The PR and Jira comment label it as pending manual validation. The default workflow skips Docker and model repair. The Jira Test Author Bot posts links to the PR, workflow run and evidence after the PR exists. A QA Discovery coverage comment can appear earlier because it is a separate workflow.

For optional full verification, select `verify` when manually dispatching the workflow for an eligible QA job. It runs all three suites in disposable Docker containers and allows one repair when every failing test matches an authorized generated file and test title. The repair worker receives only those tests as modification targets. Existing test failures, incomplete reports, and a failed second pass block the PR. The worker reads the existing OpenAI credential only when needed and runs in the model container. The isolated test runner receives no model credentials. Deploy the updated CDK role before enabling a live trial of repair. A repair consumes model tokens and no Fargate launch credit.

The review workflow logs when it reads the GitHub `main` ref to verify snapshot freshness. A transient transport failure on that read can trigger up to two retries. Each check still requires the current ref to match the approved snapshot. If the read fails after the retries, the workflow stops before publication.

Deploy with `AutoPublish=OFF`. Configure the following before enabling it.

1. In the GitHub repository, create the `daymark-publish` environment and set its deployment branch policy to the selected branch `main` before provisioning the AWS role.
2. Supply the ARN of the AWS account's GitHub Actions OIDC provider as `GitHubOidcProviderArn`. Use issuer `https://token.actions.githubusercontent.com` and audience `sts.amazonaws.com`. Copy the stack output `AutomationReviewRoleArn` into the GitHub environment variable `DAYMARK_REVIEW_ROLE_ARN`. The AWS role trusts only the `daymark-publish` environment of this repository through GitHub's immutable OIDC subject, which includes the owner and repository IDs. The role has read access to the pilot stack metadata, journal, QA and Automation reports, the two publishing credentials, and the existing `daymark/openai` secret.
3. Provision two Systems Manager Parameter Store parameters in `us-east-1` as Standard-tier `SecureString` values using the default AWS-managed `aws/ssm` key. Store `appId` (the numeric ID as a string) and `privateKey` (the PEM as a JSON string) in `/daymark/github-qa-app`. Store `email` and `token` in `/daymark/jira-test-author`. Use a secure input mechanism and apply the same project, account and stage tags as the stack. The Test Author account must match the third `BotIds` entry. The GitHub App needs Actions, Contents and Pull requests write access on this repository. The dispatcher reads only the App parameter and requests an Actions-only installation token. The PR publisher reads both parameters and requests a separate Contents and Pull requests token. The parameters and the OIDC provider are managed outside the stack.
4. Pin a current `main` snapshot for one approved Story with a known test gap and confirm at least two launch credits are available for QA and Automation. Enable `AutoPublish=ON` and perform a fresh human transition into QA AUTOMATION. Look for the workflow in the GitHub Actions tab and verify that the PR predates the Test Author Jira comment. Leave the PR for human review.

Choose `verify` before publishing if a successful repair should be included in the PR. An existing branch is reused only for the identical candidate, and a different proposal needs human review. Reviewers can also run the suites from the PR branch. GitHub serializes publish runs for the same QA job. If GitHub creates the PR and Jira publication fails, fix the Jira issue and rerun the same workflow while its snapshot still matches `main`. It reuses the bot's open PR for the identical commit and checks the existing Jira marker before posting. A verification run with failed checks blocks publication. Failed stream deliveries go to the existing stream failure queue.

After the demo, switch `AutoPublish` to OFF and let active review runs finish before teardown. Delete the two external publishing parameters separately when removing the pilot. Retain the shared account OIDC provider.

### Viewing Daymark

For a local interactive demo use the [regular Daymark setup](../README.md#run-daymark). For an approved AWS test run a single `DemoTask` on `ClusterName` using Fargate, the output `Subnets` and `SecurityGroup`, a public IP and ECS Exec enabled. The task starts PostgreSQL 16 on loopback with disposable data, seeds six tasks, starts Daymark on loopback, checks the home page and stops after 15 minutes. It has no public listener or persistent database. Only the demo task has Session Manager channel access.

With an authorized Session Manager client, use the [ECS forwarding target](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html) for the web container and open http://127.0.0.1:3300 during the run.

```bash
aws ssm start-session --target "ecs:${CLUSTER_NAME}_${TASK_ID}_${WEB_RUNTIME_ID}" \
  --document-name AWS-StartPortForwardingSessionToRemoteHost \
  --parameters '{"host":["127.0.0.1"],"portNumber":["3000"],"localPortNumber":["3300"]}'
```

## Operations dashboard

In CloudFormation, open the pilot stack outputs and copy `OperationsDashboard`. Open that dashboard in CloudWatch with access to the pilot metrics and log groups. The default window is three hours. Use the incident time range for older jobs and check the timestamp on the latest capacity sample.

| Panel | What to look for |
| --- | --- |
| Launch capacity | Limits, launches used and launches available from the journal meter, sampled by the existing five-minute reconciliation. An unavailable sample or a stale timestamp calls for checking the journal and results Lambda. |
| Jobs by role and state | Admissions and terminal outcomes (`completed`, `blocked`, `failed`) for Product, QA and Automation. One job can appear in both admission and terminal counts. Average duration runs from admission to the terminal journal update and includes startup and reconciliation. |
| Recent job events | Use the Story key and job ID to connect the timeline to worker diagnostics and the evidence bucket. |
| Work queue and dead-letter queues | Waiting and in-flight work, oldest waiting message and visible stream or dispatch failures. Check message age and depth together when investigating delays. |
| Lambda errors | Correlate infrastructure errors with the selected time range. Use the terminal job events and worker logs for errors inside agent containers. |

The event widgets start collecting data with this deployment. The first capacity sample can take five minutes plus log ingestion. Existing SQS and Lambda metrics retain their prior history. The dashboard uses native service metrics and Logs Insights, with zero custom metrics.

### Trace a pilot run

1. Open the Jira Story and follow the QA comment's analyzed revision and report links. Find its job ID in **Recent job events** or in the journal. For a failed task, search the role's log group for that ID and `daymark.worker.failed`. For a blocked QA job, follow the report linked from Jira to read the blockers.
2. For a completed Automation proposal, match the Automation journal record to its `qaJobId`. Find its report under `reports/automation/` in the private evidence bucket and the **Daymark SCRUM-N (proposal)** run in [GitHub Actions](https://github.com/matiasbinagora/qa-dashboard-project/actions). Proposal mode publishes for human review without running the proposed tests. The optional verify mode runs the checks.
3. If publication succeeds, follow the PR link in the Test Author Jira comment. Verify that the PR targets `main`, was opened by `cli-qa-agent[bot]` and is ready for review. [SCRUM-22](https://binagora-matias.atlassian.net/browse/SCRUM-22?focusedCommentId=10076) and [run 52373539379](https://github.com/matiasbinagora/qa-dashboard-project/actions/runs/52373539379) show the evidence chain from before the ready-for-review change.
4. If the flow stops, locate the last durable outcome before retrying. Check the queue and both dead-letter queues, then confirm the pinned revision, issue and launch capacity. For a fresh QA run on the approved issue, use a new human transition to QA AUTOMATION after resolving the cause. For a GitHub workflow failure, inspect the failing step and check for an existing PR before rerunning to avoid redundant work. Follow [recovery guidance](#boundaries-and-recovery) for queued jobs.

## Planning estimate

Illustrative USD amounts for US East (N. Virginia), before free tiers and taxes. DaymarkPilot runs in this region. Recalculate before changing capacity or adding always-on services.

| Item | Assumption | Estimate |
| --- | --- | ---: |
| Three [Fargate](https://aws.amazon.com/fargate/pricing/) agent tasks and [IPv4](https://aws.amazon.com/vpc/pricing/) | 120 billed seconds each, 0.25 vCPU, 1 GB. CPU at $0.000011244/vCPU-second, memory at $0.000001235/GB-second and IPv4 at $0.005/hour | $0.00196/run |
| OpenAI | [Recorded phase 5 workload](../agents/PILOT.md#live-results), including retries, 20,504 input and 1,022 output tokens. Actual snapshot size and output vary. | $0.01998/run |
| Optional Daymark and PostgreSQL task | 900 billed seconds, 0.5 vCPU, 2 GB, one IPv4. Allow extra time for startup. | $0.00853/demo |
| [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) | Four secrets at $0.40 each when both Jira feedback secrets are provisioned | $1.60/month |
| [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) | Eight standard single-metric alarms at $0.10 each | $0.80/month |
| [Operations dashboard](https://aws.amazon.com/cloudwatch/pricing/) | One custom dashboard with 11 native metrics. AWS lists an allowance of three custom dashboards with up to 50 metrics each. Logs Insights charges separately by data scanned. | Covered if allowance is available |
| [ECR](https://aws.amazon.com/ecr/pricing/) and [S3](https://aws.amazon.com/s3/pricing/) | Illustrative 2 GB of images at $0.10/GB and 0.1 GB of S3 Standard at about $0.023/GB | $0.20/month |

The example totals about **$0.022 per three-role run** or **$0.030 with a demo**, plus **$2.60/month** for alarms, secrets and illustrative storage at the listed rates. No always-on application, database or NAT gateway is provisioned. Add API Gateway, Lambda, DynamoDB reads and storage, SQS, logs, reconciliation, secret and S3 requests, bootstrap storage, data transfer and any additional retries. Retained assets can incur charges after teardown. The launch limit controls admissions only. Set a separate account budget and provider spending controls before phase 6B.
