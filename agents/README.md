# Daymark agents

The three roles use the OpenAI Agents SDK for TypeScript. Each invocation has its own runner, validated input, structured output and turn limit. The orchestrator owns side effects. None of the roles can change a Story's status.

| Role | Input | Result |
|---|---|---|
| Story Reviewer | Story in To Do with its original criteria and Jira context | Readiness verdict, blocking questions and optional suggestions. The adapter posts the review and manages `ai-ready`. |
| QA Planner | Story in QA AUTOMATION, numbered criteria and human clarifications | Black-box scenarios with expected outcomes and requirement gaps |
| Test Author | Approved scenarios and test-framework examples at the pinned revision | New Vitest or Playwright files or an authoring blocker |

Development stays with a person. Moving a Story to In Progress does not dispatch QA. The dispatcher must supply a trusted Story key and resolve the development revision independently of model output. Only SCRUM Stories labeled `agent-pilot` and without `foundation` are eligible.

## Run the local demonstration

Use Node 22, Git and Docker. Run these commands at the repository root. The initial installation and image builds require network access.

```sh
nvm use
npm ci
npm test
docker pull postgres:16-alpine
docker build -f agents/Checks.Dockerfile -t daymark-checks:phase4 .
npm run agents:demo
```

The demo uses the committed HEAD. It runs the real SDK with deterministic responses in [fixtures.ts](fixtures.ts). Jira and GitHub operations stay in memory. The synthetic Story `SCRUM-90001` asks whether a title search preserves both matching tasks in order. The demo creates a real temporary Git branch in a disposable bare repository, checks that only the proposed test was added, builds Daymark and runs all three suites in Docker. It prints the SHA, results, diff and a simulated review link, then removes the temporary repository. No real Story, remote branch or pull request is created.

The check runner uses a fresh PostgreSQL instance and an isolated network with no external connectivity. It receives selected files via Git archive, with no checkout or host credentials mounted. Rebuild the checks image after dependency changes. These checks exercise untrusted proposals in disposable containers. Review the actual assertions and diff before merging. Passing tests alone cannot establish that an assertion captures the business requirement.

## Check Codex independently

```sh
docker build -f agents/Dockerfile -t daymark-agent:phase4 .
docker run --rm --network none --read-only --tmpfs /tmp:rw,size=96m \
  --entrypoint /opt/daymark/node_modules/.bin/tsx daymark-agent:phase4 \
  /opt/daymark/agents/codex-smoke.ts
```

This invokes the [experimental Codex tool](https://openai.github.io/openai-agents-js/guides/tools/) and the installed Codex CLI against a local Responses fixture inside the container. It checks the integration without spending tokens or evaluating model quality.

## Runtime boundary

[workflow.ts](workflow.ts) defines the trusted adapter interface. [runtime.ts](runtime.ts) can run one job per read-only model container. Supply `OPENAI_MODEL` and `OPENAI_API_KEY` through the host environment for live inference. Optional `USE_CODEX=1` makes the read-only review tool available exclusively to Automation. The shared production prompts send the Planner only Jira context and give Test Author examples from the test directories. The optional post-merge coverage path has explicit access to the product snapshot. SDK tracing is disabled. Keep secrets out of Story text and source files.

The model worker has no Jira or GitHub credentials. The [phase 5 pilot](PILOT.md) uses the corresponding refinement, QA or test author bot for each write. Only the orchestrator can request Done. The default receiver classifies events. The Compose pilot enables durable queueing and deduplication.

## Review and closure

- Missing revisions, ambiguous criteria, blocked scenarios and incomplete evidence keep the Story open. Invalid model output aborts the run.
- The orchestrator accepts only new files in `tests/unit/`, `tests/integration/` or `e2e/` for approved gaps. It verifies the Git diff and runs tests against that exact commit before requesting review.
- If coverage is complete, the same checks run on the existing revision and no empty PR is created.
- All three suites must return successful, nonempty reports for the same SHA. Each mapped scenario must appear by exact title in its suite. A failed report blocks closure even with exit code zero.
- A generated branch stops at review. After a merge, the trusted dispatcher must send a `verify` event with the final commit. QA and the suites run again. The orchestrator checks the repository head, PR state and current Story before requesting Done. The adapter must distinguish a verified merge from a closed or unknown PR.
