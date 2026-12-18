# Product and QA pilot with Jira, OpenAI, and AWS

**December 17, 2026** — Phases 1–5 are complete locally. The three roles use deterministic model responses in the [offline demo](agents/README.md). The [local pilot](agents/PILOT.md) exercises the queue and isolated checks. The [live pilot](agents/PILOT.md#live-results) reached Done after the merge. The dedicated receiver verified two signed Jira updates.

The pilot should demonstrate that a team can refine, implement, and verify a new Story with reproducible evidence even when the developer’s Mac is offline. A person implements the feature. Three agents handle product analysis and QA.

## 1. Preserve the previous version in `old/`

We verified 591 Git index entries, 603 backup entries, and 258 archive entries before publication. We restored five sample files. See [local recovery](README.md#local-recovery).

- [x] Run `nvm use` and inventory HEAD, the index, working changes, untracked and ignored files, and symlinks. At planning time Git showed 590 status entries and no remote.
- [x] Back up staged and unstaged changes separately. Archive the application, previous agents, sample configuration, tests, documentation, and demo materials in `old/`. Document absolute link targets without copying global directories.
- [x] Keep Git, repository rules, agent and skill maps, Node version, exclusions, and this plan at the root. Keep secrets out of the archive and Git. Exclude dependencies, caches, and reproducible outputs.
- [x] Compare the manifest and hashes before moving originals. Exclude `old/` from test discovery, builds, lint, Docker contexts, and agent searches.

**Exit criteria** — Sample files restore successfully and legacy components stay outside the active tree.

## 2. Build the application and document its founding Stories

Daymark uses Next.js, TypeScript, PostgreSQL, Vitest, and Playwright. The [founding Stories](FOUNDATION.md) were written locally before implementation. The F codes are temporary internal references.

| Reference | Founding Story | Acceptance criteria |
|---|---|---|
| F01 | As a team member, I want to create tasks. | A valid title persists after reload. An empty title shows an error and creates no record. |
| F02 | I want to view and edit my tasks. | Editing changes only the selected task and preserves its ID. |
| F03 | I want to complete and reopen tasks. | Both changes persist and update the open task count. |
| F04 | I want to filter tasks by status. | All, open, and completed filters show the correct results, including empty states. |

- [x] Prepare synthetic data and a repeatable reset procedure. Read the local Next.js guide before implementation. Test business rules, persistence, and user journeys.
- [x] Record Given/When/Then criteria, files, code revision, and results for each Story. Reserve priority filtering for the demo.

**Exit criteria** — The application runs from a clean install with reproducible data and an evidence matrix for each Story. Add real Jira keys to test titles in phase 3.

## 3. Configure the SCRUM backlog

- [x] Verify states, transitions, and permissions for `To Do → In Progress → QA AUTOMATION → Done`. Preserve existing Stories. Verify that the legacy tunnel is offline before importing.
- [x] Create four Stories with the `foundation` label at creation time. Search by source reference first to avoid duplicates. Identify them as documentation of prior work. Preserve actual dates and authorship.
- [x] Link real keys, commits, and tests. Update titles with `[SCRUM-…]`, run the suites, and record evidence before moving to Done. Use bot credentials for automated writes.
- [x] Restrict the receiver to SCRUM Stories labeled `agent-pilot`. Exclude `foundation` and test filtering with simulated events.
- [x] Confirm the saved [Jira webhook filter](README.md#webhook-configuration) and the Issue created and Issue updated events in Jira administration. Keep delivery disabled until phase 5.

**Exit criteria** — Four traceable Stories. Repeating the import creates no duplicates and triggers no agents.

## 4. Implement three roles with the OpenAI Agents SDK

| Role | Trigger | Access and output |
|---|---|---|
| Product Analyst | An eligible Story is created | Reads the Story and comments, improves the description, preserves confirmed facts, and posts open questions. |
| QA Analyst | The Story enters QA AUTOMATION with an identified code revision | Reads code and tests at that revision. Publishes a matrix of criteria, coverage, gaps, and blockers. |
| QA Automation Engineer | Analysis identifies feasible test cases | Writes only missing tests on an isolated branch, runs suites, publishes evidence, and opens a PR. |

- [x] Use TypeScript and structured outputs. Try [experimental codexTool](https://openai.github.io/openai-agents-js/guides/tools/) in the third role’s container. If necessary, provide scoped SDK tools for reads, patches, and execution. Verify that the diff touches only allowed paths.
- [x] Separate credentials and tools by role. Run tests without publishing secrets. Validate the authorized issue key on the server. Treat Jira text and repository content as data that cannot grant permissions.
- [x] Keep Stories In Progress during development. Report blockers when the revision is unavailable or criteria are ambiguous. If coverage is complete, validate the existing suite without creating an empty PR.
- [x] Only the orchestrator may transition Stories. Require evidence from all required suites on the final revision, covered criteria, no failures or missing results, and a merged PR where applicable. An agent’s successful exit alone cannot close a Story.

**Exit criteria** — Contract and permission tests for each role include a failing report from a successful process that leaves the Story open.

## 5. Validate the local workflow with Docker Compose

- [x] Start the application, database, receiver, queue, and workers. Use local adapters for Jira, GitHub, and the model for repeatable tests. Isolate the code for each run.
- [x] Validate signature, identifier, project, type, and labels. Persist deduplication records and serialize work per Story. Ignore self-generated updates while allowing legitimate transitions.
- [x] Simulate duplicate delivery, restart, invalid signature, task failure, and retry. Verify that comments and PRs appear only once.
- [x] Connect the GitHub remote and validate one real pilot Story with bots and a live model. Record cost and duration.
- [x] Verify direct HTTPS delivery from Jira on a dedicated endpoint. Creation was replayed locally. Two real issue updates were verified separately after closure.

**Exit criteria** — One successful run and one blocked run, each with a Jira key, SHA, run ID, and reports. Clearly distinguish simulated and live evidence.

## 6A. Prepare infrastructure as code

The [AWS CDK project](infra/README.md) synthesizes CloudFormation locally. It operates in report-only mode with intake off by default. The following diagram includes the planned phase 6B integrations.

    Jira → API Gateway → Ingress Lambda → DynamoDB → Streams → SQS FIFO
    SQS FIFO → Dispatcher Lambda → ECS Fargate (one task per role)
    ECS → EventBridge → Results Lambda → DynamoDB / Jira
    Tasks → OpenAI, GitHub, Jira, and S3 according to permissions
    ECR → images    Secrets Manager → secrets    CloudWatch → logs and alarms

- [x] Persist the event and pending job atomically before responding. Group queue messages by Jira key. Add a dead-letter queue, concurrency limits, and a per-Story lock until the Fargate task finishes.
- [x] Match each job to its ECS task. Track launch and completion separately through [ECS events](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs_task_events.html). Reconcile expired jobs and verify private reports in S3.
- [x] Define networking, task IAM roles, encryption, retention, launch limits and deletion policies. Test an ephemeral Daymark and PostgreSQL task locally and document private access.
- [x] Test templates and run `cdk synth`. Estimate cost per run and recurring costs for networking, storage, database, and models.

**Exit criteria** — Reviewable templates, infrastructure tests, and a cost estimate without provisioning resources.

## 6B. Deploy to AWS

- [ ] Choose the test account, region, budget, and domain. Verify GitHub, Jira, OpenAI, and AWS access. Review `cdk diff` and prepare a rollback.
- [ ] Validate report-only processing on AWS first. Connect trusted Jira and GitHub adapters, an isolated test runner and the post-merge evidence gate before enabling writes.
- [ ] Deploy, provision secrets securely, publish images, and point the pilot webhook to the HTTPS endpoint. Keep only one active receiver.
- [ ] Test with the Mac offline, including a failure and retry. Document how to pause the webhook, roll back, and remove resources while retaining evidence.

**Exit criteria** — A verifiable remote run independent of ngrok, Docker Desktop, and personal sessions.

## 7. Add observability and a dashboard

- [ ] Show live data by Story, role, revision, duration, estimated cost, tests, PR, and evidence. Distinguish queued, running, blocked, failed, and completed jobs.
- [ ] Restrict report access. Alert on failed messages, stalled jobs, and closures without evidence. Cross-check dashboard data against Jira and reports.

**Exit criteria** — A viewer can trace a failure from the dashboard to an individual result without exposing secrets.

## 8. Prepare the demo script and recording scenario

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:30 | App and historical backlog | “We can already organize tasks. Now we want to find urgent ones without scanning the entire list.” |
| 0:30–1:10 | New Jira Story | “The Product Analyst turns that need into testable criteria and asks what urgent means.” |
| 1:10–1:50 | Prepared code change | “We agreed that urgent means high priority. Development is complete, so we move the Story to QA.” |
| 1:50–2:40 | Coverage matrix and test PR | “QA finds a gap in how priority and status work together. The third agent adds that test.” |
| 2:40–3:30 | Failing report and fix | “The filter includes completed tasks when we ask for open ones. The Story stays open until we fix it.” |
| 3:30–4:00 | Dashboard and Jira | “The new run confirms the fix. We can trace each criterion to its test and the change that satisfied it.” |

**Exit criteria** — Rehearse with synthetic data, two prepared revisions, backup screenshots, and measured timings. Disclose cuts that shorten wait times and hide secrets. Recording itself is outside this phase.
