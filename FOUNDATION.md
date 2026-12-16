# Task manager · Founding Stories

These local references precede implementation. Phase 3 will assign Jira keys and mark the Stories as historical work. The pilot uses a single shared list with synthetic data. Priority filtering belongs to the later demo.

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
