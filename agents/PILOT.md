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

## Live results

On December 17, 2026 the three roles used GPT-5.4 mini and the three Jira bot accounts for [SCRUM-14](https://binagora-matias.atlassian.net/browse/SCRUM-14). Creation was replayed locally. The Jira edits, transitions, comments, model calls, test execution and [draft PR #2](https://github.com/matiasbinagora/qa-dashboard-project/pull/2) were real. The Story stayed in QA AUTOMATION for review. After the merge, the verification command moved it to Done.

| Run ID | Outcome |
|---|---|
| `a94f6cf3-6656-48ac-99ce-d3656990c68d` | The first response omitted numbered criteria. A structured draft and deterministic numbering enabled refinement on retry. |
| `4fe48294-5328-4245-94a6-4934f81f6193` | QA conflated out-of-scope suites with blockers. The pilot now scopes this Story's analysis to unit coverage. All three regression suites still run. |
| `67dc8769-bd4d-401a-9033-828ff9fa4683` | QA credited an existing test with partial coverage. The 20 unit, 3 integration and 10 browser tests passed on `a56ed2c`. Closure stayed blocked. |
| `8229bce7-78f9-476c-b675-c93996b3c38c` | QA identified the missing case with mutation evidence. Automation added one test. All 21 unit, 3 integration and 10 browser tests passed at `39885a0f4baa23f7ef958b12375aea73a528f266`. The run reached review in 33.59 seconds. |

[The mutation check](title-probe.ts) deliberately drops the second matching task in a disposable copy of the filtering function. The two existing task tests still passed. The new SCRUM-14 test failed on the mutation and passed on the real implementation. The PR contains the test alone. This check is specific to this Story and the current function implementation. A source change requires reviewing the mutation target.

The six recorded model calls including retries took 20.96 seconds combined and used 20,504 input and 1,022 output tokens. Estimated standard uncached cost was USD 0.019977. Billing may differ. The local report files are in `test-results/pilot/SCRUM-14/`. The journal preserves earlier assessments. The operator used `--reassess-unit` after diagnosing the blocked assessments. The live generation command stops at review. The post-merge command handles closure.

## Verify a merge and close the Story

The review stage stores the PR URL, reviewed head, original scope and missing case in PostgreSQL. The host orchestrator can wait for that PR or check it once. Keep the pilot database volume between commands.

```sh
nvm use
npm run pilot:merge -- --watch
```

Omit `-- --watch` for a single check. The watcher polls GitHub every 30 seconds while the PR is open and exits after processing the merge. It never merges the PR. A closed, unmerged PR, mismatched repository or branch, changed head, different Git tree, moved main or changed Story prevents closure. This pilot accepts only the reviewed SCRUM-14 search case.

The orchestrator confirms the test catches the duplicate-title mutation, runs all three suites in fresh containers on the merged SHA, publishes the evidence and checks the Story and remote again before the QA bot requests Done. This stage uses deterministic checks and does not call a model. A successful verification is keyed by merge SHA. Running the command again returns the recorded outcome without another comment or transition.

## Check direct Jira delivery

Use a temporary listener dedicated to SCRUM-14. Keep the regular Compose receiver private. Start the listener in one terminal, then use a second terminal for the tunnel with the assigned ngrok HTTPS URL.

```sh
nvm use
npm run pilot:receipt
```

```sh
nvm use
ngrok http http://127.0.0.1:3220 --url "$NGROK_PUBLIC_URL" --inspect=false
```

Verify the tunnel destination and confirm an unsigned POST gets HTTP 401. An administrator can then enable the [saved webhook](../README.md#webhook-configuration) using the public URL followed by `/api/jira/webhook`. Preserve the secret and filters. The listener accepts only POST at that path, checks the signature and delivery ID with the same route as the app, and records only eligible SCRUM-14 updates. No role is dispatched. Receipts under `test-results/pilot/SCRUM-14/` contain a delivery ID hash, issue key, status, event type and receipt time. Duplicate IDs produce one file. HTTP success alone does not prove delivery. Confirm the signed receipt, disable the administrator webhook and stop the tunnel. The listener exits after 15 minutes.

## Verified post-merge result

The user merged [PR #2](https://github.com/matiasbinagora/qa-dashboard-project/pull/2) into `main` at `dedbde4178b8138e4952d74395a38f1e6561d531`. Run `9d697899-a1fd-49e3-b99d-5cea1b325bfa` verified the mutation, passed 21 unit, 3 integration and 10 browser tests, added one evidence comment and transitioned SCRUM-14 to Done. A second invocation returned the recorded result without another write.

The original listener compared the entire URL, so it missed the closure event. Jira appended query parameters to the configured path. After correcting the path check, adding and removing a temporary label produced two distinct signed `jira:issue_updated` receipts at 20:52:49 and 20:52:51 UTC on December 17, 2026. Both recorded Done and zero dispatches. The Story retained its original labels. The temporary tunnel and listener were stopped. Direct creation-to-dispatch was outside this delivery check.
