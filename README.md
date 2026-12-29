# QA Dashboard · Product and QA pilot

This pilot will trace a Jira Story from product refinement to the tests that verify its acceptance criteria. Three OpenAI Agents SDK roles handle product analysis, coverage analysis, and test automation.

## Daymark · The test application

**Daymark** is a shared task list built with Next.js, TypeScript, and PostgreSQL. It gives the pilot a working application to test before connecting Jira and the agents. You can run it locally without signing in or configuring external services.

<p align="center">
  <img src="docs/screenshots/daymark-desktop.png" width="77%" alt="Daymark on desktop with four open tasks, two completed tasks, category labels, and a progress bar">
  <img src="docs/screenshots/daymark-mobile.png" width="20%" alt="Daymark on mobile with search and status filters above the same six tasks">
</p>

*Desktop and mobile views of the six sample tasks, captured with Playwright in Chromium.*

Create a task with a title and category, then use the pencil icon to edit it. Select the circle beside a task to complete or reopen it. The counts and progress bar update as you work, and PostgreSQL keeps your changes across reloads.

**Try a test scenario.** With the sample data loaded, select **Open** and search for `dashboard`. Complete **Review the new dashboard designs**. It should disappear from the open list. Switch to **Completed** to find it again and reopen it.

**Phase 5 passed local validation.** The [Docker Compose pilot](agents/PILOT.md) exercises signed deliveries, retries and isolated checks. The [live run](agents/PILOT.md#live-results) produced [merged PR #2](https://github.com/matiasbinagora/qa-dashboard-project/pull/2) for SCRUM-14.

**Phase 6 passed the live AWS pilot.** The [SCRUM-22 GitHub Actions run](https://github.com/matiasbinagora/qa-dashboard-project/actions/runs/52373539379) published [PR #27](https://github.com/matiasbinagora/qa-dashboard-project/pull/27) as the QA GitHub App and linked it in the [Test Author Jira comment](https://binagora-matias.atlassian.net/browse/SCRUM-22?focusedCommentId=10076). The [AWS operations guide](infra/README.md#operations-dashboard) explains how to follow jobs, launch capacity and evidence across systems.

The [agent demo](agents/README.md) runs the SDK with simulated model, Jira and GitHub responses. It creates a temporary Git branch and runs real unit, integration and browser tests in Docker.

The [four founding Stories](FOUNDATION.md) are in Done. The [Jira webhook filter](#webhook-configuration) is saved and the local receiver classifies signed test events. The dedicated receiver verified two signed Jira updates during a temporary delivery test. See the [local run instructions](#run-daymark) and [implementation plan](PLAN.md). The [original demo](old/README.md) remains archived.

## Local setup

Install Git, [nvm](https://github.com/nvm-sh/nvm), and [direnv](https://direnv.net/). Enable the [direnv hook](https://direnv.net/docs/hook.html) for your shell. For zsh, add `eval "$(direnv hook zsh)"` to `~/.zshrc` once and restart the shell.

```bash
git clone https://github.com/matiasbinagora/qa-dashboard-project.git
cd qa-dashboard-project
nvm install
nvm use
cat .envrc
direnv allow .
direnv exec . node --version
git remote -v
```

When you enter the directory, direnv selects Node 22 from `.nvmrc` and loads `.env` if present. It restores your previous environment when you leave. The local app requires no Jira or model credentials. Keep secrets in your local `.env` and review changes to `.envrc` before authorizing them.

Check your GitHub identity with `gh api user --jq .login` and the destination with `gh repo view --json nameWithOwner`. The canonical repository is [matiasbinagora/qa-dashboard-project](https://github.com/matiasbinagora/qa-dashboard-project).

## Run Daymark

Start Docker with Compose v2. From the project root, run the following commands on first use.

```bash
nvm use
npm ci
npm run db:up
npm run db:reset
npm run dev
```

Open [Daymark](http://127.0.0.1:3000). The app uses one shared list with no sign-in. Keep it on localhost and use synthetic data only. The PostgreSQL credentials in Compose are for this local demo.

**Reset replaces all demo tasks** with six examples, four open and two completed. Skip `npm run db:reset` on subsequent starts to preserve your work. To stop the app press Ctrl+C, then run `docker compose stop`. The demo database uses a named volume on port 55432.

## Run the local demo dashboard

With Node 22 and dependencies installed, run `npm run ops:dashboard` and open [the dashboard](http://127.0.0.1:4174). It shows the pilot Story, agent outcomes, queue health and evidence links. **Start Daymark** opens a separate local demo instance. Use `npm run ops:dashboard -- --sample` for rehearsal without AWS. See the [dashboard guide](ops/dashboard/README.md) for access, operator controls and the local runbook.

## Verify a clean install

After installing dependencies, run these commands in order. Integration and browser tests share a disposable PostgreSQL service on port 55433. Each case resets that service, so run the suites sequentially. Playwright starts a separate production server on port 3217.

```bash
nvm use
npx playwright install chromium
npm run db:test
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
npm run test:e2e
```

To preview the production build with demo data, start the demo database and run `npm start` with port 3000 free.

## Jira pilot

The SCRUM board uses **To Do → In Progress → QA AUTOMATION → Done**. The four historical Stories went directly to Done after verification to avoid simulating development events.

To audit the import, set `JIRA_URL`, `JIRA_PROJECT_KEY=SCRUM`, `JIRA_REFINEMENT_BOT_EMAIL`, and `JIRA_REFINEMENT_BOT_API_TOKEN` in your private `.env`. Use the dedicated bot account. Never commit credentials.

```bash
nvm use
node --env-file=.env scripts/import-foundation.mjs
```

The default run is read-only. The original import used `--apply` after confirming that the previous tunnel was offline. The script searches by source label and summary marker before creating a Story. It stops if a recorded Jira key is missing or conflicts with the search result. Run only one importer at a time. It never comments on or transitions existing Stories.

### Webhook configuration

The saved **QA Dashboard Agent Workflow** configuration selects **Issue created** and **Issue updated** with the following JQL.

```jql
project = SCRUM AND issuetype = Story AND labels = "agent-pilot" AND labels NOT IN ("foundation")
```

Keep the webhook disabled outside a [controlled delivery test](agents/PILOT.md#check-direct-jira-delivery). The dedicated listener validates real Jira signatures using `JIRA_WEBHOOK_SECRET`. Never expose the fixture receiver on port 3218. See [post-merge verification](agents/PILOT.md#verify-a-merge-and-close-the-story) for closure checks.

The default receiver only classifies signed events. In pilot mode it returns HTTP 202 after persisting an eligible job. Duplicates and ignored events return HTTP 200. A `foundation` label overrides `agent-pilot`. Run `npm test` to verify the filter and `npm run pilot:verify` with the pilot stack running to exercise the queue.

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
