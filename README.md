# Daymark QA Dashboard

Daymark is a Next.js task board backed by PostgreSQL. The QA pilot follows a Jira Story from refinement through coverage review to a Playwright test proposal in GitHub. The local dashboard is the presenter view for the pilot.

| Start here | What you get |
| --- | --- |
| [Run the demo dashboard](#run-the-local-demo-dashboard) | Sample agent activity and a button that launches a disposable Daymark instance |
| [Run Daymark directly](#run-daymark) | The task board with a persistent local PostgreSQL database |
| [Connect to the AWS pilot](#connect-to-the-aws-pilot) | Live Story, agent events, queue health, launch capacity, and evidence links |
| [Read the AWS architecture](#aws-architecture) | How Jira events become agent jobs and a GitHub pull request |

## Local setup

Install Git and [nvm](https://github.com/nvm-sh/nvm). For Daymark, install and start Docker with Compose v2. The dashboard's sample view opens without Docker. Docker is required when you click **Start Daymark**.

```bash
git clone https://github.com/matiasbinagora/qa-dashboard-project.git
cd qa-dashboard-project
nvm install
nvm use
npm ci
```

The `.nvmrc` selects Node 22. The local app and dashboard sample mode need no Jira, GitHub, AWS, or OpenAI credentials. If you use [direnv](https://direnv.net/), review [`.envrc`](.envrc) before running `direnv allow .`. Keep any integration credentials in your private environment.

## Run the local demo dashboard

```bash
npm run ops:dashboard -- --sample
```

1. Open [the dashboard](http://127.0.0.1:4174). The **Sample data** label distinguishes illustrative metrics from live AWS data.
2. Try the time range and agent filters. The dashboard shows admissions, terminal outcomes, durations, queue depth, and shortcuts to Jira, GitHub Actions, pull requests, and CloudWatch.
3. Click **Start Daymark** with Docker running. The dashboard seeds an isolated PostgreSQL container, builds the app, and opens [Daymark](http://127.0.0.1:3100) in a separate tab after the health check. If the browser blocks the tab, click **Open Daymark** once the app is ready.

![Desktop demo dashboard in sample mode with agent outcomes, queue health, and recent job events](docs/screenshots/dashboard-desktop.png)

*Sample dashboard captured in Chromium with Playwright. [View the mobile layout](docs/screenshots/dashboard-mobile.png).*

Press Ctrl+C to stop the dashboard and the Daymark process it started. The rehearsal database keeps its state while the container runs. To end the rehearsal and discard its temporary database, run:

```bash
docker compose --project-name daymark-presenter --file ops/dashboard/compose.yaml stop db
```

Set `DAYMARK_DASHBOARD_PORT` if port 4174 is occupied. See the [dashboard guide](ops/dashboard/README.md) for the data sources, presenter access, and operator runbook.

## Run Daymark

For a standalone task board with changes retained across restarts, start Docker and run:

```bash
npm run db:up
npm run db:reset
npm run dev
```

Open [Daymark](http://127.0.0.1:3000). The board is a shared local list with no sign-in. Use synthetic data and keep it on localhost.

**Run `npm run db:reset` only when you want to replace the demo tasks.** It seeds four open and two completed examples in the persistent demo database. Skip it on subsequent starts to keep your work.

<p>
  <img src="docs/screenshots/daymark-desktop.png" width="72%" alt="Daymark desktop task board showing six tasks and a progress bar">
  <img src="docs/screenshots/daymark-mobile.png" width="23%" alt="Daymark mobile layout with the same seeded task list">
</p>

*Desktop and mobile Daymark views captured in Chromium with Playwright.*

**Try a scenario.** Select **Open**, search for `dashboard`, and complete **Review the new dashboard designs**. The task disappears from the search results, and the Open filter and search text stay in place. Switch to **Completed** to find and reopen it. Press Ctrl+C to stop the web app, then run `docker compose stop db` to stop its database.

## Connect to the AWS pilot

Live mode needs [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) and a signed-in AWS profile with access to **DaymarkPilot** in `us-east-1`. Ask the pilot operator for read access to the stack, CloudWatch logs and metrics, the launch meter, and SQS queue attributes. The Jira and GitHub links open in your own browser session.

```bash
aws sts get-caller-identity --region us-east-1
npm run ops:dashboard
```

Open [the dashboard](http://127.0.0.1:4174). It shows the pilot issue, pinned revision, recent agent outcomes, and queue status. The **Operator details** panel contains launch capacity and Lambda errors. A live connection failure leaves a visible status and preserves the last successful reading for the selected time range when available.

**Change the launch limit.** An authorized operator can restart the dashboard with `npm run ops:dashboard -- --operator` and open **Operator details**. Enter a new cumulative limit and confirm it. The dashboard checks the deployed template ceiling, requires an idle pilot, and validates the CloudFormation change set before applying it. See the [operator permissions and procedure](ops/dashboard/README.md#increase-launch-capacity-as-an-operator).

### Jira pilot

The board flow is **To Do → In Progress → QA AUTOMATION → Done**. Keep the handoffs visible in Jira.

1. Create an eligible Story in **To Do** with `agent-pilot`. When label-based refinement is enabled, Refinement can expand the description and post questions or link its report.
2. Confirm the acceptance criteria. Have the operator pin the Story key and the hash of a reviewed source snapshot, then move the Story through **In Progress** into **QA AUTOMATION**. The human transition starts QA Discovery for the selected Story.
3. Follow the QA comment and report. If QA finds an actionable test gap, Test Author proposes tests and the configured GitHub workflow opens a PR for human review. Proposal mode publishes the candidate for review. The separate verification mode runs the checks.
4. Review the PR and intended test evidence, then move the Story to **Done** in Jira.

[SCRUM-22](https://binagora-matias.atlassian.net/browse/SCRUM-22?focusedCommentId=10076), its [Actions run](https://github.com/matiasbinagora/qa-dashboard-project/actions/runs/52373539379), and [merged PR #27](https://github.com/matiasbinagora/qa-dashboard-project/pull/27) show a complete historical evidence trail. The later [ready-for-review change](https://github.com/matiasbinagora/qa-dashboard-project/pull/28) controls how new test PRs open.

### Webhook configuration

The **QA Dashboard Agent Workflow** webhook subscribes to **Issue created** and **Issue updated** events. An administrator configures the approved target from the stack's `Webhook` output or an authorized local test endpoint.

```jql
project = SCRUM AND issuetype = Story AND labels = "agent-pilot" AND labels NOT IN ("foundation")
```

The receiver validates the Jira signature with `JIRA_WEBHOOK_SECRET` and deduplicates deliveries. Enable delivery only for an approved pilot run. For a local fixture run and signed webhook checks, see the [Docker Compose pilot guide](agents/PILOT.md). For credentials, deployment, snapshot pinning, and cleanup, see the [AWS runbook](infra/README.md).

## AWS architecture

```mermaid
flowchart TB
    Jira["Jira Story<br/>Creation and transitions"]
    Comments["Jira activity<br/>Bot updates and evidence links"]
    Actions["GitHub Actions<br/>Review and publish the proposal"]
    PR["Test pull request<br/>Human review"]
    Presenter["Local presenter dashboard"]

    subgraph AWS["AWS · DaymarkPilot"]
        direction TB
        Intake["API Gateway + intake Lambda<br/>Verify signed webhook"]
        Journal["DynamoDB + Streams<br/>Job journal and launch meter"]
        Queue["SQS FIFO + dispatch Lambda"]
        Agents["ECS Fargate<br/>Refinement · QA Discovery · Test Author"]
        Evidence["Private S3<br/>Source snapshots and reports"]
        Results["EventBridge + results Lambda<br/>Verify results and reconcile jobs"]
        Feedback["Jira feedback and review dispatch Lambdas"]
        Observe["CloudWatch metrics and logs<br/>SQS dead-letter queues"]

        Intake --> Journal --> Queue --> Agents --> Results
        Agents <-->|read inputs and write reports| Evidence
        Results -->|record job outcome| Journal
        Results -->|via DynamoDB Streams| Feedback
        Queue -. queue health .-> Observe
        Results -. outcomes and capacity .-> Observe
    end

    Jira -->|signed webhook| Intake
    Feedback -->|refinement and QA comments| Comments
    Feedback -->|test proposal ready| Actions
    Actions -. read evidence using OIDC .-> Evidence
    Actions -->|QA GitHub App| PR
    Actions -->|post PR and run links| Comments
    Presenter -.-> Observe

    classDef core fill:#fff4e2,stroke:#f59e2b,color:#434343
    classDef external fill:#f3f3f3,stroke:#999,color:#434343
    class Intake,Journal,Queue,Agents,Evidence,Results,Feedback,Observe core
    class Jira,Comments,Actions,PR,Presenter external
    style AWS fill:#fcfaf7,stroke:#cccccc,color:#434343
```

The local Daymark app is the system under test. QA Discovery reads a pinned source snapshot, and GitHub Actions publishes the test proposal. Use the [AWS runbook](infra/README.md) for the detailed event flow, permissions, recovery, and cost estimates.

## Verify a clean install

With Node 22 and Docker running, execute the checks in order. Integration and browser tests share a disposable PostgreSQL database on port 55433. Playwright starts a separate app server on port 3217.

```bash
npx playwright install chromium
npm run db:test
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npm run test:e2e
```

For a fresh CDK assembly, run `npm --prefix infra ci` then `npm --prefix infra run check`. The [SDK agent demo](agents/README.md) uses simulated model and service responses and can run the real checks in Docker. The [foundation Stories](FOUNDATION.md) and [implementation plan](PLAN.md) document the project's history and requirements.

### Refresh the README screenshots

Run the sample dashboard in one terminal as described above. In another terminal, start a production build with the seeded **test** database:

```bash
npm run db:test
npm run db:reset -- test
npm run build
DAYMARK_TEST=1 npm start -- --port 3217
```

From a third terminal, install Chromium with `npx playwright install chromium` if needed, then run `node scripts/capture-readme.mjs`. The script verifies that the dashboard is in sample mode and Daymark has six seeded tasks before writing desktop and mobile PNGs to `docs/screenshots/`. If you started the sample dashboard on a different port, pass the same `DAYMARK_DASHBOARD_PORT` to the capture command.

## Historical archive

[old/](old/) contains source code, sample configuration, tests, agents, presentations, videos, and documentation. Repository rules, agent and skill maps, and the Node version remain at the root. The archived README describes the previous demo.

The original symlinks used absolute paths on the development machine. The archived links resolve within `old/`.

| Original link | Original target relative to the repository root | Archived relative target |
|---|---|---|
| `.codex/agents` | `.agents/adapters/codex` | `../.agents/adapters/codex` |
| `.opencode/agents` | `.agents/agents` | `../.agents/agents` |

## Local recovery

The private `.phase1-local/` backup exists only on the original machine. Git and Docker exclude it. Never publish it. The local `.env` is outside both the backup and `old/`.

- `HEAD`, `status`, `index-list`, and `untracked` record the initial state.
- `index` and `staged/` preserve the original Git index and its files. The `staged.patch` and `unstaged.patch` files capture both layers of changes relative to the saved revision.
- `working/` holds working files, including untracked files. `manifest.json` records SHA-256 hashes and permissions or symlink targets.
- `originals/` retains the files removed from the active tree, including dependencies and generated output.

To recover a file safely, copy its path from `working/` to an empty destination. Use `staged/` for the staged version. For example, compare the two versions from the repository root with `diff .phase1-local/staged/opencode.json .phase1-local/working/opencode.json`. Backup symlinks retain their original absolute targets.
