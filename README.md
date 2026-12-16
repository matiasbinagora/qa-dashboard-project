# QA Dashboard · Product and QA pilot

The pilot will trace a Jira Story from product refinement to the tests that verify its acceptance criteria. Three agents will handle product analysis, coverage analysis, and test automation.

**Phase 1 is complete.** The [original demo](old/README.md) is archived. Phase 2 will introduce a task manager and document the Stories behind its initial features. There is no application package to install or run at the repository root yet.

See the [implementation plan](PLAN.md) for the Jira, OpenAI Agents SDK, Docker, and AWS milestones. Write all project documentation in English.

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

When you enter the directory, direnv selects Node 22 from `.nvmrc` and loads `.env` if present. It restores your previous environment when you leave. Phase 1 requires no credentials. Keep secrets in your local `.env` and review changes to `.envrc` before authorizing them.

Check your GitHub identity with `gh api user --jq .login` and the destination with `gh repo view --json nameWithOwner`. The canonical repository is [matiasbinagora/qa-dashboard-project](https://github.com/matiasbinagora/qa-dashboard-project).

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
