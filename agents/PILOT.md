# Phase 5 local pilot

Use Node 22, Git and Docker Compose from the repository root. The four pilot containers run alongside the original development databases. The web app and webhook receiver share port 3218 on localhost. PostgreSQL on localhost port 55434 stores the pilot task list, delivery receipts, queued runs, role requests and recorded effects in a named volume. Two workers use deterministic responses through the Agents SDK.

## Reproduce the two scenarios

```sh
nvm use
npm ci
docker build -f agents/Checks.Dockerfile -t daymark-checks:phase4 .
npm run pilot:up
npm run pilot:verify
```

The host dispatcher runs during verification. It uses the committed HEAD, a temporary bare Git repository and isolated Docker test containers. Workers have no Docker socket, repository mount or live credentials. The local receiver uses a public fixture secret. Keep it on loopback and never tunnel it to Jira.

- The script sends concurrent duplicates, retries after restarting the web service and workers, and submits a second delivery ID for the same transition. Invalid signatures and missing IDs fail before dispatch. Bot edits and unrelated transitions remain idle.
- PostgreSQL locks the first unfinished job for each Story. A separate journal records completed work. The successful scenario injects a failure immediately after a simulated PR is created. The retry reuses that PR and its reports. A simulated merge triggers fresh checks on the final revision before Done.
- The blocked scenario deliberately reverses the expected order of the matching tasks. Its generated unit test must fail, leave the Story open and produce no PR.

Each run writes JSON under `test-results/pilot/<batch>/` with synthetic keys, run IDs, commit IDs, suite results, elapsed time and zero model cost. Temporary Git objects are discarded. The fixture does not publish to Jira or GitHub. Use `npm run pilot:down` to stop these services and retain the database.

## Configure the live model

1. Select the intended project on the [API keys page](https://platform.openai.com/api-keys). Choose **Create new secret key** and copy the key when it is first displayed. Keep it private.
2. Check [API billing](https://platform.openai.com/settings/organization/billing/overview). ChatGPT subscriptions and API usage have [separate billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).
3. Add the following entries to the existing, ignored root `.env`. Preserve all Jira settings and replace the placeholder locally.

```dotenv
OPENAI_API_KEY=replace_with_your_project_key
OPENAI_MODEL=gpt-5.4-mini
```

The model setting is an API model ID. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) supports structured outputs. Run `nvm use` and `npm run pilot:config` to check that both entries are present. This check makes no API request and prints no values. Never paste the key into a chat, screenshot, issue, PR or shell command.

## Run the authorized pilot

Only run this step with explicit approval for model costs, Jira changes and a draft test PR. Keep Compose running. The script targets [SCRUM-14](https://binagora-matias.atlassian.net/browse/SCRUM-14) exclusively. It verifies the Jira tenant, three distinct bot accounts, labels, creator, Story summary, GitHub identity and remote. It expects the current remote main commit to be available locally and the GitHub CLI to be authenticated as the repository owner.

```sh
docker build -f agents/Dockerfile -t daymark-agent:phase4 .
npm run pilot:live
```

The live dispatcher replays creation locally through the signed route using the verified Jira record. The orchestrator moves the Story through In Progress and QA AUTOMATION for existing functionality, then queues QA directly. It ignores bot-generated webhook updates. This replay cannot establish that Jira delivered an HTTPS webhook. Keep the administrator webhook disabled until a dedicated HTTPS endpoint is available.

The dispatcher sends the Story and selected Daymark code to the model, updates the description, posts bot comments and may push new tests to `qa/SCRUM-14-phase5` and open one draft PR. It stops for human review. Check any open product questions or errors before retrying. It never merges or closes the live Story. The model worker receives only model settings. Jira, Git and Docker operations stay with the host. Live reports under `test-results/pilot/SCRUM-14/` include token counts and duration. The uncached estimate uses the linked standard GPT-5.4 mini prices. Other models have no estimate. Check actual spend in [Usage](https://platform.openai.com/usage), especially when using additional tools.

This is a single-machine pilot. The local database has development credentials and stores job data. Use a trusted workstation. The dispatch commands process the targeted runs on demand. They do not watch the backlog continuously.
