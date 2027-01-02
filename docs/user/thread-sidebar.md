# Working with threads

## Start a thread

Choose **New thread** and a project. On web or desktop, Shift-click to use the current project. Mobile reuses the last project unless you turn off **Settings → General → Use last project**.

Threads in one checkout share files and a branch. Choose **New worktree** for isolation, or **New thread in this worktree** in the branch toolbar to share one. On web and desktop, Shift-click several models in a new Git thread to give each the same prompt in its own worktree.

Press `Cmd/Ctrl+Enter` to send and open another draft or, from an idle thread, advance to the next thread. Add Shift if that's already your send shortcut.

### Start without a project

Pick **No project** (`mod+alt+n` on web or desktop). **Turn into project** keeps the scratch folder in place. Use [Git actions](./source-control.md#show-git-actions) → **Initialize Git** for version control. Deleting the thread leaves its folder under `~/.t3/scratch`. Scratch threads aren't available inside a Git-managed T3 data directory.

## Move or repair a thread

Choose **Move to project…** on an idle thread. The conversation, its side chats and [subagents](./subagents.md), and its link follow you. Files stay behind. A side chat or subagent that is still working, or a subagent with its own worktree, blocks the move. [Moving between machines](./remote-access.md#continue-a-thread-on-another-machine) can transfer files too.

For a missing workspace, restore it and choose **Check again**, **Choose folder** for a worktree, or **Continue without project** for an empty folder. **Change project folder** affects every thread using that project folder.

## Find and organize work

- Search by title, branch, PR, project or message with `Cmd/Ctrl+K` or mobile thread search. Quote an exact phrase. Missing results? On web or desktop check **Projects → All environments** beside Search. Drag the left window edge to restore a hidden sidebar.
- **Copy reference** prefers the PR. Use **Copy link** (**Copy thread** on mobile) for the conversation or **Copy other → Thread ID** for scripts.
- Pin or drag threads to reorder them. On mobile use **Arrange threads**. **Settings → General → Working section** moves busy threads out of Active until they finish or need you. **Boring sidebar (group by project)** disables this and manual thread ordering.
- Enable **Settings → Labs → Thread groups** on each machine. From the thread menu choose **Add to group**, **Move to group** or **Remove from group** (long-press → **More** on mobile). Use the group menu to start a thread, edit or ungroup. Reopen a settled member to find a fully settled group. Joining an entirely snoozed group can snooze the new member too.

## Settle, snooze, and archive

Use the thread menu. On web and desktop, `mod+z` undoes a change while the notice is visible.

- **Snooze** until a preset time, **Custom…** or **Indefinitely**. Work continues. Input requests, errors and messages can wake it early. Expand **Snoozed** in the sidebar and choose **Wake thread**. Edit presets in **Settings → Threads → Snooze options**.
- **Settle** keeps the thread searchable. Reopen from **Settled** or send a message. Idle terminals close and [settle actions](./t3-json.md) can run. Check [worktree cleanup](./project-settings.md#storage-cleanup) before leaving uncommitted work.
- **Archive** removes it from search and blocks messages, including scheduled tasks. Restore in **Settings → Archive**.

On web and desktop, drag from **Settle**, **Un-settle** or **Wake** across several rows. Press `Esc` to cancel.

![Dragging down from one thread's Settle button selects the threads below it; releasing settles all of them and the Settled count goes up](./images/drag-to-settle.webp)

## Link a pull request

Open PRs matching the branch link automatically. Right-click a PR link on web or desktop to link or unlink it. By default, seven idle days or a merged or closed PR can settle a thread. Other open linked PRs prevent PR-based settlement. Active work and pending input block automatic settlement.

Change the rules in **Settings → Threads** or choose the thread title → **Auto-settle behavior → Never**. See [PR watching](./source-control.md#linked-pull-requests-and-watching).

## Resume after a usage limit

Choose **Resume** in an empty composer after reset. If the provider gives a reset time, choose **Resume at reset** or **Snooze until reset**. Set defaults in **Settings → Threads**. A thread set to resume continues early once its usage readings show the used-up limit clearing. Choose **Cancel auto-resume** to stop retries.

- **Delegated work** can wait up to five minutes for a known quota reset. For longer waits, the parent receives the limit and reset time. Settling or archiving the parent prevents automatic retries of its local subagents. A **Resume at reset** choice on the child still applies. Cancel a task you’ve replaced so it stays stopped.
- **Workflow steps** follow the workflow’s retry policy. You can still choose **Resume at reset** on a specific step.

## Side chats

On web or desktop send `/side <question>` or `/btw <question>`, or select reply text and choose **Ask in side chat**. The side chat shares the parent's folder, permissions and starting context. Find it under **Side chats** in thread details or above the mobile composer. Choose **Add to chat** to bring back results. Deleting or archiving the parent also affects its side chats.

![The right panel, highlighted, open beside a thread. Its + button opens a new tab: Browser, Terminal, Files, Diff, Pull request, Linked items, Device, or Side chat](./images/right-panel.webp)

Side chats and [subagents](./subagents.md) open beside the thread. Cmd/Ctrl-click to open in the main view. Change the default in **Settings → Chat**. For a separate desktop window enable **Settings → Labs → Thread pop-out windows** and choose **Pop out into window** from the thread menu.

## Permanent thread

- **Permanent thread**: Choose **Make permanent** from a thread's menu to keep it at the very top, above drafts and **Pinned**, with an accent color and a star. It cannot be settled, snoozed, archived, unpinned, moved, or grouped, and it never settles on its own. Each machine has one, shared by all your devices, and making another thread permanent replaces it. Choose **Stop being permanent** to return the thread to **Pinned**. On mobile, **Make permanent** is under **More** > **Organize**, and the Assistant's chat stays behind its own button instead of in the list.

## Threads started by agents

When an agent starts a new thread to do part of its work, that thread goes into a collapsed
**Started by agents** section below the active list, on web, desktop, and mobile. A task another
environment hands to this one goes there too, unless you can see the thread that sent it. Subagents
still show inside the thread that started them.

These threads settle on their own once their work ends, whether it finished, failed, or was stopped,
even with automatic settlement turned off. One stopped by a usage limit stays open so it can resume.
The agent that started a thread still gets its result, and finishing one does not notify you.
A thread moves to your active list while it needs an approval or an answer. Sending it a message
makes it yours and restores the usual settlement rules. Pin, snooze, and un-settle change its
placement until you undo that choice or new activity resumes the usual rules. Threads an agent started here before this update stay where they are; tasks from another
environment move there no matter when they started.

## Run a workflow

A workflow runs a sequence of stages in one thread. Ask your agent to create one
with instructions, success criteria, and an attempt limit for each stage. On web
and desktop, open the thread details to see **Workflows**; on mobile, open
**Workflows** above the conversation. The APK example saves a draft that syncs a
fork, checks, builds, verifies and publishes an APK, then waits for manual
installation confirmation. Saving a draft runs nothing; choose **Start** to run it.

Each stage records its outcome and evidence. The next stage starts only after the
agent reports success. **Retry** keeps successful stages and retries the failed
stage within its attempt limit. An interrupted stage requires inspection before
retrying, because it may already have changed files or published an artifact.
**Resume when ready** continues a stage waiting for input or confirmation.

Workflow state survives a server restart. Pause and cancel prevent later stages
from starting; they allow current work to finish. Stages use the thread's selected
provider and permissions. The provider needs access to T3's workflow tools to
report results. For the APK example, publication and installation are separate
outcomes: publishing a download does not confirm what is installed on your phone.

## Keep files with a thread

Open **Artifacts** in the thread details on web or desktop, or in the thread’s **More actions** menu on mobile. Add files from your device, or ask the agent to publish a file it created, such as an APK, report, or archive. Artifacts are copied onto the thread’s server and can be downloaded from any client connected to that environment. The server must be online.

You or the agent can rename, replace, or delete an artifact. On mobile, use **Open** to hand a file to another app, or **Save or share** to keep a copy. On Android, APK artifacts show **Install and open** instead of **Open**. The download and install keep going after you leave the app, with a notification for progress and for anything that needs a tap. The first time, Android asks you to allow installs from T3 Code. Each file can be up to 2 GB. Settling a thread keeps its artifacts; deleting the thread removes them.
