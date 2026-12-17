# Task manager · Founding Stories

The F references predate implementation. The four Jira Stories document existing work. Their creation dates reflect the import, and Git preserves the original authorship and implementation dates.

| Source | Jira key | Source label |
|---|---|---|
| F01 | SCRUM-10 | daymark-f01 |
| F02 | SCRUM-11 | daymark-f02 |
| F03 | SCRUM-12 | daymark-f03 |
| F04 | SCRUM-13 | daymark-f04 |

All four Stories carry the `foundation` label. The pilot uses a single shared list with synthetic data. Priority filtering belongs to the later demo.

## F01 · Create a task

As a team member, I want to capture a task so I can return to it later.

- Given a title with non-whitespace content, when I save it, then one open task appears with its trimmed title and remains after reload.
- Given a blank or whitespace-only title, when I submit it, then I see a validation error and the list stays unchanged.

## F02 · View and edit tasks

As a team member, I want to correct a task without creating a duplicate.

- Given multiple saved tasks, when I open the list, then I can see each title and completion state.
- Given a selected task, when I save a revised title, then that task keeps its ID and status, the other records are unchanged, and the revision survives reload.
- Given an edit in progress, when I cancel, then the saved task stays unchanged.

## F03 · Complete and reopen a task

As a team member, I want to mark work done and reopen it if more work is needed.

- Given an open task, when I complete it, then the open count decreases by one and the completed state survives reload.
- Given a completed task, when I reopen it, then the open count increases by one and the open state survives reload.

## F04 · Filter by status

As a team member, I want to focus on unfinished work or review what I have completed.

- Given a mixed list, when I choose All, Open, or Completed, then I see exactly the matching tasks.
- Given an active filter, when a task stops matching, then it leaves the view and the counts update.
- Given a filter with no matches, when I view it, then an empty state appears and I can return to All.

## Jira import and verification

On December 17, 2026, the refinement bot created SCRUM-10 through SCRUM-13. Each Story references its original code revision and acceptance criteria. The test author bot recorded the results before transitioning each Story directly to Done. Each has one evidence comment. Two subsequent import runs found the existing keys without creating duplicates.

The rerun with Jira keys passed all 15 application checks listed below and three additional [webhook checks](tests/unit/webhook.test.ts). The signed receiver simulation excluded historical events, including events labeled both `foundation` and `agent-pilot`. No remote delivery was tested.

## Phase 2 verification record

On December 16, 2026, revision `accdcdb5fef153424b7ec35fff0e92173bb4b0de` passed a clean npm install, lint, type checking, and a production build with Node 22.23.2. All 15 test executions passed. These are local results with synthetic data. This baseline predates the Jira import.

| Story | Implementation | Unit | PostgreSQL | Chromium desktop and mobile |
|---|---|---|---|---|
| F01 | [Validation](lib/tasks.ts), [writes](lib/store.ts), [form](app/board.tsx) | 1 passed | 1 passed | 2 passed |
| F02 | [Editor](app/board.tsx), [update](lib/store.ts) | — | 1 passed | 2 passed |
| F03 | [Status and counts](app/board.tsx), [persistence](lib/store.ts) | — | 1 passed | 2 passed |
| F04 | [Filtering](lib/tasks.ts), [list](app/board.tsx), [layout](app/globals.css) | 1 passed | — | 4 passed |

See the [unit tests](tests/unit/tasks.test.ts), [integration tests](tests/integration/store.test.ts), [browser tests](e2e/tasks.spec.ts), and [reproduction steps](README.md#verify-a-clean-install). The browser suite uses desktop and mobile viewport emulation in Chromium. The F04 total includes layout checks at both widths.
