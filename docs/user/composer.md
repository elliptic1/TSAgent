# Messages and context

## Attach files

Drag, paste or pick up to 100 files. Mobile also accepts shares from other apps. Uploads start immediately on the thread's machine. Wait for them to finish before sending or reloading.

- Images allow 10 MiB each and 80 MiB total. Other files allow 50 MiB each, up to 2 GiB on web and desktop for local or direct LAN/Tailscale connections. Provider limits still apply. Most agents get a video path. [Antigravity](./providers-antigravity.md#skills-and-attachments) can send video to Gemini.
- On local desktop, **Folder…** gives the agent a path without uploading.
- When answering an agent's **question**, choose **Attach files**, paste an image or tap the mobile attachment button. Only custom answers support files. The 100-file limit covers the entire set of answers. The agent gets saved paths.
- Messages allow 120,000 characters. Pastes of 32 KiB or more become files. `Cmd/Ctrl+Shift+V` pastes inline and **skips [secret detection](./secrets.md)**.

Open a file chip to preview. **Unlock** uses the password on your device. Save a copy before the host file moves or disappears. Right-click media or long-press on mobile for save options. Pause a video for **Copy video frame**.

## Reference work

- Select reply or plan text and choose **Cite**. Select the quote to add a comment. Change live formatting in **Settings → Chat → Rich text composer**.
- Type `@` for a thread, project path or model. A mention leaves the workspace and model unchanged. Agents read referenced threads on demand. Dragging a thread from an unlinked environment attaches a transcript instead.
- On web and desktop, type `#` and a PR number or search term.

## Send while the agent is working

Choose **Settings → Chat → Follow-up behavior → Queue** for the next turn or **Steer** to change the current one where supported. For the opposite action, press `Cmd/Ctrl+Enter` (add Shift if that's your send shortcut) or long-press Send on mobile.

Find queued messages below the conversation or above the mobile composer. **Edit** preserves your draft. **Remove** cancels. **Send now** steers immediately, except for slash commands that must wait. On web and desktop, `Option/Alt+Up` at the start of the draft edits the newest queued message.

After a stop or restart, choose **Resume** in an empty composer to release paused messages. Mobile queues offline and resumes uploads on reconnect.

## Prompt stash

On web and desktop, `Cmd/Ctrl+S` stashes a draft after uploads finish. Press it in an empty composer to restore. Uploaded files require the original environment and expire after 24 hours. Choose **Attach again** if needed. Use Up and Down in an empty composer to recall sent prompts.

## Edit an earlier prompt

Choose **Edit from here** on web or desktop. **Revert and keep changes** rewinds the conversation and preserves files. **Revert files too** restores the checkpoint, **discarding your own later edits**. It requires an unshared worktree. Rewind needs provider support and can't undo external actions.

## Commands and skills

Type `/` for commands or `$` for [skills](./tools.md). Use `:skill-name` to insert editable local instructions. Start provider commands at the beginning of a message.

- `/compact` reduces context where supported. `/clear` starts a new session with earlier messages still visible.
- `/fork` starts another thread through the last completed reply. Use [side chats](./thread-sidebar.md#side-chats) for a quick question.
- If a tool change hasn't applied, run **Restart agent session** from the command palette.

## Goals

With Codex, Claude, Grok Build, and OpenCode 2.2.5+, send `/goal <criteria>` (for example, `/goal all tests in packages/api pass`) so the agent keeps working across turns until the goal is met.

- `/goal` shows the current goal; `/goal clear` removes it.
- Codex, Grok Build, and OpenCode support `/goal pause` and `/goal resume` (stopping pauses the goal).
- On Claude, stopping ends the current turn but keeps the goal active for your next message.
- Sending a new goal or `/goal resume` while working interrupts the current turn unless queued; `/goal clear` and `/goal pause` interrupt only when the agent is actively working on the goal.

## Custom models and defaults

Choose a default in **Settings → Threads** on web or desktop. A project's available default takes priority over the environment's. Without either, T3 Code tries your last selection. Add unlisted models in the provider’s **Models** section under **Settings → Providers** except for Antigravity.

Use Tab or Right Arrow to accept a suggested prompt (space on mobile) or Escape to dismiss. Suggestions use your plan. Disable **Settings → Threads → Suggest next prompt** to stop requests.

## Switch providers

When switching providers or resuming a fork without native history, repeat essential constraints and reattach files. The new session gets selected history, prioritizing the original request and recent turns. It can retrieve older messages. Attachments and reasoning traces don't transfer. Set `T3CODE_CONTEXT_HANDOFF_TOKEN_CAP` on the server to change the initial allowance (default 16,000 tokens, range 1,024–64,000).

## Activity log

Expand a step to inspect commands and output or **Open diff**. Under **Settings → Chat → Tool calls in chat** (**Appearance** on mobile), hide successful calls or select **Zen** to hide intermediate messages too. Approvals, questions and errors remain visible.

On web and desktop, **Settings → Chat → Screen reader announcements** reads progress. **Screen reader window title** exposes thread and project names on shared screens.

## Read replies aloud

In **Settings → Voice → Read aloud**, choose a device voice, download a model on the environment or select a paid provider. Cloud voices send reply text through your environment to that provider. Check local model licenses before commercial use. Choose **Read aloud** beside a reply to start or stop, or select text → **Read from here**. For dictation see [Voice input](./voice-input.md).

## Dictate a draft

Use the microphone beside Send on macOS desktop, supported iPhones and iPads,
or Android devices with a speech-recognition app installed. Dictation inserts
text at the cursor or replaces your selection; review the draft and press Send
when ready. You can dictate into a message that already contains text.

On macOS, enable Dictation in System Settings → Keyboard. Stop using the system
Dictation controls. On iOS, finish with the checkmark or cancel the recording;
on-device transcription requires a supported device with iOS 26 or later.
Android opens the installed speech-recognition app's dialog; finish or cancel
there. Language support, offline availability, and audio processing on Android
depend on that app.

## Run work in parallel

On web, desktop, and mobile, press and hold the send button while an agent is
working to choose **Queue**, **Steer now**, or **Start parallel agent**. On web and
desktop, right-click the button or focus it and press the Down arrow to open the
same menu. Steering requires an active turn that supports it. A parallel agent
works in the same workspace while the foreground agent continues, and reports
its result back to this thread. If the turn ends before the parallel task can
start, the message returns to your draft. Update the connected T3 Code server
if the parallel action is unavailable.

## Voice conversation

In **Settings → Integrations → Voice conversation**, select an OpenAI, Grok, or
local/custom provider, configure its model and credentials, and enable **Talk to T3**.
Each provider saves its own API key, model, voice, and connection settings. Select
a provider to restore its setup; on mobile, tapping a provider also saves your
current edits. OpenAI defaults to WebRTC, while Grok uses WebSocket. Changing
OpenAI’s connection method also updates its endpoint automatically.
Use the app's microphone button to start a conversation. You can create projects,
open or message threads, settle or unsettle them, archive or restore them, ask for
progress, and interrupt an agent. New errors and requests for attention are announced
while connected. Existing agent permissions still apply; approvals stay in the UI.

Ask the voice assistant to remember a role or preference, such as “Act as the COO of my company.” She saves it for future sessions in the connected environment. You can ask her to change or forget it, or review and edit **Saved instructions** in Voice conversation settings. These instructions are shared across devices connected to that environment.

A conversation controls the environment shown in its panel. On web and desktop,
switching environments ends it; on mobile, end the conversation before switching.
Mute pauses microphone input; **End** closes the connection and releases the microphone.
Audio and requested project/thread context are sent to your configured provider.
Provider API usage is billed separately from coding-agent subscriptions. The
recent voice transcript is saved on the connected server. New conversations on
web, desktop, and mobile use that history, so you can end on one device and continue
on another connected to the same environment. Wait for **Ended** before switching
devices; a save error means the latest words have not reached the server. **Start
fresh** clears this shared voice history for the environment.

To talk without a voice provider or API key, set **Conversation engine** to
**Coding agent**. Your browser transcribes what you say and reads replies aloud, and
a coding agent on your existing subscription answers from a thread named
**Talk to T3**, using that project's default model. Pick a fast model there; each
reply takes a full agent turn, and the microphone pauses while the agent thinks and
speaks. This engine needs a browser with built-in speech recognition (Chrome, Edge,
or Safari), which may send audio to the browser vendor. It is not available in the
desktop or mobile apps yet.

Custom servers must implement the selected OpenAI- or xAI-compatible realtime
protocol, including function calls. WebRTC uses an SDP endpoint; WebSocket uses
24 kHz mono PCM16 audio. Model, voice, optional transcription model, connection URL,
and client-secret URL are configurable. A different native protocol needs an adapter.
The API key stays in T3's server secret store. Authenticated providers must expose
a client-secret endpoint returning a short-lived `value`; unauthenticated local
servers can leave the API key and client-secret URL blank.

The connection endpoint is reached from the device running the UI, while the
client-secret endpoint is reached from the T3 server. `localhost` therefore refers
to different machines when using T3 remotely. Remote browser microphone access
requires a secure page; use HTTPS/WSS endpoints and allow the app's origin in your
voice server's CORS configuration.
On iOS and Android, use **Talk to T3** to start the same conversation. Configure the
connection under **Settings → Voice conversation** for the connected environment.
Voice ends if another app interrupts audio, or if you put the iOS app in the
background. Finish dictation before starting a conversation. On Android, an active
conversation continues when you lock the screen or switch apps. Tap the voice
notification to return to T3 Code and end the conversation. For a local voice server,
use an address reachable from the phone; `localhost` refers to the phone itself.

On Wear OS, open T3 Code on your paired watch and tap **Talk to T3**. The watch uses its
microphone and speaker; your phone carries the live connection and uses its saved
server pairing. You do not need to pair the watch with the server separately.
Recent conversation history and saved instructions come from the same environment
used on your Mac and phone. End the conversation and let it finish saving before
switching devices. If the phone disconnects, completed utterances stay on the watch
and sync when you retry. Keep T3 Code and Tailscale available on the phone for remote
access to your Mac. When voice is enabled, Android keeps the connection runtime
available in the background and shows a connection notification on the phone.
Disable voice to stop that background connection.

If you use a Hermes agent, keep a thread named **Hermes** and it appears at the top of the
watch app. Opening it starts listening right away, sends what you say, and reads the reply
aloud. You can turn reading off in the chat. The watch also lists **Hermes** as its own app,
so you can put it on a watch face or assign it to a button. Answer its approval requests on
your phone or computer.
