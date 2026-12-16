<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# QA Dashboard Agent Rules

## Documentation language

Write and maintain all project documentation in English, including plans, READMEs, Jira Stories, agent reports, diagrams, presentations, and speaker notes.

## Archive boundary

Exclude `old/` (legacy demo) and `.phase1-local/` (private recovery data) from routine searches, coverage discovery, builds, tests and deployment. Inspect them only for an explicit historical or recovery task. Keep these exclusions when adding new tooling.

## Scope

- Jira project: `SCRUM`
- Board flow: `To Do` -> `In Progress` -> `QA AUTOMATION` -> `Done`
- Demo app: Next.js App Router with Playwright in `e2e/`
- Runtime: Node 22 managed by nvm; always run `nvm use` first.

## Agent Responsibilities

- `local-story-refiner` updates only the supplied Story description and refinement comment.
- `local-qa-test-discovery` reads code and Jira, comments coverage gaps, and does not edit code or transition issues.
- `local-test-author` writes only missing Playwright tests, runs them, and reports exact results.

## Jira Identity

- For Jira MCP reads, use cloud ID `55630bf8-9fbf-4bab-bf46-7df60196d267`; do not use the site hostname as the cloud ID.

Interactive Jira context uses the Docker MCP Toolkit `default` profile. Automated writes must use the dedicated bot credentials from `.env`, never the MCP identity. Never log tokens or include them in comments.

## Webhook Safety

- Validate `X-Hub-Signature` with `JIRA_WEBHOOK_SECRET`.
- Ignore non-Story issues and unrelated projects.
- Deduplicate by `X-Atlassian-Webhook-Identifier`.
- Do not create loops from bot-generated updates.
- Keep mutations limited to the supplied issue.

## Test Conventions

- Use accessible roles and visible user behavior.
- Avoid arbitrary sleeps and implementation-detail selectors.
- Every generated test title includes its Jira key, e.g. `[SCRUM-12] ...`.


<!-- BEGIN centralized-agent-policy -->
## Centralized agents and skills

Global reusable agents are `global-orchestrator`, `global-backend-developer`, `global-frontend-developer`, `global-aws-specialist`, `global-qa-automator`, `global-qa-manual`, and `global-code-reviewer`. Preserve this repository's specific roles under `local-*`.

Skills are maintained globally in `~/.agents/skills/<name>/SKILL.md`, including their references, scripts and assets. Read `.agents/skill-map.json` for the exact names of this repository's preserved variants before choosing a generic skill. Global storage does not broaden a project-specific skill's scope. This central location replaces earlier project-local skill source statements in this document; project workflows and permissions still apply. Runtime-managed skills retain their runtime's update mechanism.

Every new implementation or review Git worktree must be created under the main repository's `.worktrees/` directory. Keep `/.worktrees/` in that repository's `.gitignore`. Resolve the main checkout through `git worktree list --porcelain`, even when currently inside a linked worktree. Never use a shared Projects/.worktrees directory, /tmp, or an external Orca checkout for new work. Do not relocate or remove an existing worktree without checking its state and active users.
<!-- END centralized-agent-policy -->


<!-- BEGIN global-skills-only -->
## Global skills source

Always discover and load skills from `/Users/matiasbinagora/.agents/skills/<name>/SKILL.md`. Do not install, copy, or recreate skills inside this repository or its worktrees. Read `.agents/skill-map.json` to resolve legacy names to the exact globally preserved variant for this checkout; read `.agents/agent-map.json` for agent aliases. The global skill package includes its scripts, references and assets. Resolve old project-local skill paths to that mapped global package. Project-specific requirements still apply; a globally stored project variant is not a policy for every repository. This source rule supersedes any older local-skill location statement.
<!-- END global-skills-only -->
