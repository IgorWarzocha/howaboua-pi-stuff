# @howaboua/pi-github-watch

## 0.0.11

- Call `github_watch({})` to see usage. The tool no longer accepts `action: "help"`.

## 0.0.10

- Shortened watch receipts and notifications. Help explains when automatic updates arrive.

## 0.0.9

- GitHub Watch always uses compact watch help, including in standalone installs.

## 0.0.8

- Known Codex, Cursor Bugbot and CodeRabbit quota notices appear in the UI without waking the agent.
- Shorter watch help clarifies target references, when watches stop and how to resume a paused watch.

## 0.0.7

- PR watches now notify when the head commit changes, even without a new comment or review.

## 0.0.6

- Return `OK` after cancelling all watches.

## 0.0.5

- Requires Pi 1.5 or newer.
  - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.
  - Feedback notices now frame replies and review resolution around the current task rather than prescribing a response.
  - Watch schedules now display check times to the minute.
  - Removed the TypeBox installation requirement.

## 0.0.4

- - GPT mode uses note-style watch help.
  - Active watch results now state that updates arrive automatically without polling or a separate CLI watch.

## 0.0.3

- Use denser watch help in PCC GPT prompt mode.

## 0.0.2

- - Added GitHub Actions run watches that wake the session when a run finishes. Completed runs return their result immediately.
  - Added consistent tool discovery across native, Code and Notebook modes, with compact help in PCC GPT prompt mode.
  - PR watches now surface unresolved review threads, including existing feedback, without repeated notifications for unchanged threads. Notices encourage replies and resolution after feedback is addressed.
  - Conversation watches now detect edits while ignoring the authenticated account's replies and duplicate inline-review receipts.
  - PR watches now stop when the PR is closed or merged. Already-closed PRs return their state without starting a watch.

## 0.0.1

- Initial release: opt-in GitHub issue and PR comment watches, with delayed PR checks and notifications that wake the same session across providers.
