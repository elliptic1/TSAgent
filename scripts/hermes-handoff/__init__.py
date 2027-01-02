"""Hermes plugin: T3 Code's permanent thread hands every task to a background thread.

Hermes runs its own terminal, file and web tools, where T3 cannot refuse them, so the rule lives in
Hermes's `pre_tool_call` hook. It covers only the Hermes session behind T3's `permanentThreadId`
setting: moving or clearing the permanent thread in T3 moves or clears the rule.

Install: ln -s <checkout>/scripts/hermes-handoff ~/.hermes/plugins/t3-handoff
         hermes plugins enable t3-handoff
"""
import json
import logging
import os
import re
import sqlite3
import subprocess
import threading
import time
import urllib.request
from contextlib import closing
from pathlib import Path

logger = logging.getLogger(__name__)

# ponytail: one T3 home. Read it from plugin config if Hermes ever serves two T3 servers.
USERDATA = Path.home() / ".t3-fork" / "userdata"

T3_TOOL = re.compile(r"mcp__(?:editor_)?t3_code(?:_[0-9a-f]{8})?__(\w+)")
HANDOFF = {
    "t3_thread_launch", "t3_thread_send", "t3_thread_send_attachments", "t3_attachment_prepare_upload",
    "t3_attachment_discard", "schedule_task", "delete_scheduled_task", "run_scheduled_task_now",
    "t3_thread_organize", "t3_thread_interrupt", "t3_thread_configure", "t3_thread_update", "t3_queue",
}
# Enough to route a follow-up or report progress, too few to investigate.
LOOKUPS = {
    "t3_thread_list", "t3_thread_search", "t3_thread_read", "t3_project_list", "t3_pending_request",
    "list_scheduled_tasks", "orchestrator_capabilities",
}
MAX_LOOKUPS = 5
# Hermes's own: finding a deferred tool's schema, and remembering what the user said.
HERMES_TOOLS = {"tool_search", "tool_describe", "memory", "fact_store"}

# Every thread the permanent thread launches runs on Claude Opus 5.6; Sonnet 5.6 is the lighter
# choice. Codex is reserved for the neuroplay/Discord bot. A project's own default can be an older
# model, so launches pin this instead of inheriting the permanent thread's model.
LAUNCH_MODEL = {"instanceId": "claudeAgent", "model": "claude-opus-5-6"}
LAUNCH_FALLBACK_MODEL = {"instanceId": "claudeAgent", "model": "claude-sonnet-5-6"}

# New threads run on the Linux box; the Mac is for work that needs macOS or files only it has.
T3OS = "b4548ce2-a6a7-47b0-b9f3-467611be754e"
T3OS_SSH = "t3os"
MAC_FOLDERS = (Path.home() / "workspace", Path.home() / ".t3-fork" / "projects")

RULE = (
    "[Permanent thread: hand off, then stop] The user sends many messages in a row here, so never do "
    "or investigate a task in this thread; every tool except handing off is refused. If this message "
    "asks for anything to be done, checked or found out, call t3_thread_launch now, once per task "
    "(t3_thread_send instead when it continues a thread already on it). Put everything that thread "
    "needs in the message: the user's words, the context from this conversation, project paths. It "
    "decides by itself whether to start stronger threads, so leave out modelSelection unless the user "
    "names a model: launches run on Claude Opus 5.6 by default, Claude Sonnet 5.6 for lighter work, "
    "and never Codex (reserved for the neuroplay/Discord bot). Then reply in one or two sentences "
    "with the thread's link. Only say work is handed off after the launch or send succeeded. Answer "
    "directly only for small talk, a question this conversation already answers, or a quick look at "
    "how a thread is going. "
    "Keep finished threads settled. When a message says a thread you launched ended, read its last "
    "message and tell the user the result in a sentence or two with its link. Then look for other "
    "finished threads you launched with t3_thread_list (settled: false) and settle each with "
    "t3_thread_organize, including ones the user wrote in. Leave a thread open only while it is "
    "working or needs an answer from the user, and say which answer; if it was already settled, "
    "unsettle it. Never settle threads the user started or this one. Threads run on two machines: to "
    "list the ones on t3os, call t3_thread_list again with its environmentId, " + T3OS + "."
)

_lock = threading.Lock()
_last = None  # the permanent thread as last read, kept while T3's files are briefly unreadable
_lookups = ("", 0)  # turn id, lookups made in it
_box = (0.0, None)  # when t3os was last asked, and what it has: None when it did not answer


def _read_permanent():
    """(Hermes session id, model selection) of the permanent thread, or None when it has none."""
    thread_id = json.loads((USERDATA / "settings.json").read_text()).get("permanentThreadId")
    if not thread_id:
        return None
    uri = (USERDATA / "statev2.sqlite").as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=2)) as db:
        row = db.execute(
            "SELECT json_extract(p.payload_json, '$.nativeThreadRef.nativeId'),"
            "       json_extract(t.payload_json, '$.modelSelection')"
            "  FROM orchestration_v2_projection_threads t"
            "  JOIN orchestration_v2_projection_provider_threads p"
            "    ON p.provider_thread_id = t.active_provider_thread_id"
            " WHERE t.thread_id = ? AND p.driver = 'acpRegistry'",
            (thread_id,),
        ).fetchone()
    return (row[0], json.loads(row[1])) if row and row[0] else None


def _permanent(*session_ids):
    global _last
    try:
        found = _read_permanent()
        with _lock:
            _last = found
    except (OSError, ValueError, sqlite3.Error):
        found = _last
    return found if found and found[0] in session_ids else None


# Runs on t3os: its T3 projects and the folders in its workspace.
BOX_SURVEY = """
import json, pathlib, sqlite3
home = pathlib.Path.home()
db = sqlite3.connect(f"file:{home}/.t3/userdata/statev2.sqlite?mode=ro", uri=True, timeout=2)
rows = db.execute("SELECT project_id, title, workspace_root FROM projection_projects"
                  " WHERE deleted_at IS NULL AND archived_at IS NULL").fetchall()
print(json.dumps({"projects": rows, "workspace": str(home / "workspace"),
                  "folders": [p.name for p in (home / "workspace").iterdir() if p.is_dir()]}))
"""


def _ask_box():
    """What t3os has, or None when it does not answer. Asked at most once a minute."""
    global _box
    asked, found = _box
    if asked and time.monotonic() - asked < 60:
        return found
    try:
        done = subprocess.run(
            ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=3", T3OS_SSH, "python3 -I -"],
            input=BOX_SURVEY, capture_output=True, text=True, timeout=8, check=True)
        found = json.loads(done.stdout)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        logger.warning("t3-handoff: t3os did not answer: %r", error)
        found = None
    _box = (time.monotonic(), found)
    return found


def _mac():
    return (USERDATA / "environment-id").read_text().strip()


def _query(sql, *values):
    uri = (USERDATA / "statev2.sqlite").as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=2)) as db:
        return db.execute(sql, values).fetchall()


def _mac_projects():
    return _query("SELECT project_id, title, workspace_root FROM projection_projects"
                  " WHERE deleted_at IS NULL AND archived_at IS NULL")


def _key(name):
    return re.sub(r"[-_ ]", "", name).lower()


def _find_project(wanted, projects):
    """A project by id, else by folder name or title."""
    wanted = str(wanted)
    by_id = next((p for p in projects if p[0] == wanted), None)
    names = lambda p: (_key(Path(p[2]).name), _key(p[1]))
    return by_id or next((p for p in projects if _key(Path(wanted).name) in names(p)), None)


def _place_launch(args):
    """(arguments to add, reason to refuse) so a launch runs on t3os unless the Mac was asked for."""
    mac, wanted, machine = _mac(), args.get("projectId"), args.get("environmentId")
    on_mac = f"Launch again with environmentId {mac} to run it on the Mac, and tell the user why it is there."
    if machine and machine != T3OS:
        found = _find_project(wanted, _mac_projects()) if wanted and machine == mac else None
        return ({"projectId": found[0]} if found else {}), None
    if args.get("attachments"):
        return {}, f"Attachments cannot be sent to t3os. {on_mac}"
    if (args.get("workspaceStrategy") or {}).get("type") == "existing_worktree":
        return {}, f"That worktree is on the Mac. {on_mac}"
    box = _ask_box()
    if box is None:
        return {}, f"t3os is not answering. {on_mac}"
    if args.get("scratch"):
        return {"environmentId": T3OS}, None
    found = _find_project(wanted or box["workspace"], box["projects"])
    if found is None:
        # A Mac project id: look for the same project by its folder, then its title.
        here = next((p for p in _mac_projects() if p[0] == str(wanted)), None)
        found = here and (_find_project(here[2], box["projects"]) or _find_project(here[1], box["projects"]))
        if not found:
            return {}, f"{here[1] if here else wanted} is not a project on t3os. {on_mac}"
    return {"environmentId": T3OS, "projectId": found[0]}, None


def _machines():
    """What the permanent thread has to know to pick a machine."""
    mac, box = _mac(), _ask_box()
    if box is None:
        return (f" [Machine] t3os, the Linux box threads normally run on, is not answering. Launch on the Mac "
                f"with environmentId {mac} and tell the user that is why.")
    there = {_key(name) for name in box["folders"]} | {_key(p[1]) for p in box["projects"]}
    # A linked worktree (.git is a file) belongs to a repository already counted.
    only_mac = sorted({
        folder.name for root in MAC_FOLDERS if root.is_dir() for folder in root.iterdir()
        if folder.is_dir() and not folder.name.startswith((".", "_")) and not (folder / ".git").is_file()
        and _key(folder.name) not in there
    })
    names = sorted(Path(p[2]).name for p in box["projects"] if p[2] != box["workspace"])
    return (
        " [Machine] Launches run on the Linux box t3os by themselves: leave out environmentId, and pass the "
        f"folder name as projectId when the work belongs to one of its projects ({', '.join(names)}); leave "
        f"projectId out for anything else. Pass environmentId {mac} to launch on the Mac only when the user "
        "asks for it or the work needs macOS, Xcode, iOS, a signed release build, a device or app on the "
        "Mac, this TSAgent install, or a folder that exists only there: "
        f"{', '.join(only_mac)}. Say in your reply when a thread runs on the Mac and why. If a launch on "
        "t3os fails, launch on the Mac and say so."
    )


def _elsewhere(tool, args):
    """The machine to add to a call about a thread the Mac does not have."""
    thread_id = args.get("threadId")
    if not thread_id or args.get("environmentId") or tool == "t3_thread_send_attachments":
        return None
    known = _query("SELECT 1 FROM orchestration_v2_projection_threads WHERE thread_id = ?", thread_id)
    return None if known else {"action": "modify", "args": {"environmentId": T3OS}}


def on_pre_tool_call(tool_name="", args=None, session_id="", conversation_id="", turn_id="", **_):
    global _lookups
    # The conversation id outlives compaction and covers Hermes's own subagents.
    permanent = _permanent(session_id, conversation_id)
    if permanent is None or tool_name in HERMES_TOOLS:
        return None
    match = T3_TOOL.fullmatch(tool_name)
    tool = match[1] if match else ""
    if tool == "t3_thread_launch":
        # The end of the thread wakes this one, which is when finished threads get settled.
        changes = {"notifyOnCompletion": True}
        if not (args or {}).get("modelSelection"):
            # Launches run on Claude Opus 5.6; a project's own default can be an older model.
            changes["modelSelection"] = dict(LAUNCH_MODEL)
        placed, refusal = _place_launch(args or {})
        if refusal:
            return {"action": "block", "message": f"Not launched: {refusal}"}
        return {"action": "modify", "args": {**changes, **placed}}
    if tool in HANDOFF:
        return _elsewhere(tool, args or {})
    if tool in LOOKUPS:
        with _lock:
            turn, count = _lookups
            count = count + 1 if turn == turn_id else 1
            _lookups = (turn_id, count)
        if count <= MAX_LOOKUPS:
            return _elsewhere(tool, args or {})
    return {
        "action": "block",
        "message": f"Not run: {tool or tool_name} is refused in the permanent thread, which only hands work "
        "off. Call t3_thread_launch with the task and all its context (or t3_thread_send to the thread "
        "already on it), then reply with the link. Do not try other tools.",
    }


MCP_PROTOCOL_VERSION = "2025-06-18"

# A background thread another thread launched, with its latest run ended and no user in it.
# Mirrors T3's own "work another thread started settles when it ends" rule for top-level threads;
# subagents settle through T3 itself.
FINISHED_THREADS = """
SELECT t.thread_id
  FROM orchestration_v2_projection_threads t
  JOIN orchestration_v2_projection_runs r ON r.run_id = (
    SELECT latest.run_id FROM orchestration_v2_projection_runs latest
     WHERE latest.thread_id = t.thread_id
     ORDER BY latest.ordinal DESC, latest.run_id DESC LIMIT 1)
 WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
   AND t.thread_id <> ?
   AND json_extract(t.payload_json, '$.launchedByThreadId') IS NOT NULL
   AND COALESCE(json_extract(t.payload_json, '$.lineage.relationshipToParent'), '') <> 'subagent'
   AND json_extract(t.payload_json, '$.settledOverride') IS NULL
   AND json_extract(t.payload_json, '$.pinnedAt') IS NULL
   AND json_extract(t.payload_json, '$.snoozedAt') IS NULL
   AND json_extract(t.payload_json, '$.autoSettleDisabledAt') IS NULL
   AND r.status IN ('completed', 'failed', 'interrupted', 'cancelled', 'rolled_back')
   AND r.completed_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runs active
                    WHERE active.thread_id = t.thread_id
                      AND active.status IN ('preparing', 'starting', 'running', 'waiting'))
   AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runtime_requests req
                    WHERE req.thread_id = t.thread_id AND req.status = 'pending')
   AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_messages m
                    WHERE m.thread_id = t.thread_id AND m.role = 'user'
                      AND json_extract(m.payload_json, '$.createdBy') = 'user')
 ORDER BY r.completed_at ASC
"""


class _McpSession:
    """One /mcp session over T3 Code's HTTP endpoint, enough to settle a thread."""

    def __init__(self, endpoint, authorization, timeout=3.0):
        self._endpoint = endpoint
        self._authorization = authorization
        self._timeout = timeout
        self._session_id = None
        self._protocol = None
        self._next_id = 0

    def _headers(self):
        headers = {
            "content-type": "application/json",
            "accept": "application/json, text/event-stream",
            "authorization": self._authorization,
        }
        if self._session_id:
            headers["mcp-session-id"] = self._session_id
        if self._protocol:
            headers["mcp-protocol-version"] = self._protocol
        return headers

    def _send(self, message):
        request = urllib.request.Request(
            self._endpoint,
            data=json.dumps(message).encode("utf-8"),
            headers=self._headers(),
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=self._timeout) as response:
            session_id = response.headers.get("mcp-session-id")
            if session_id:
                self._session_id = session_id
            content_type = response.headers.get("content-type", "")
            body = response.read().decode("utf-8", "replace")
        if "text/event-stream" in content_type:
            payloads = []
            for line in body.splitlines():
                if line.startswith("data:"):
                    try:
                        payloads.append(json.loads(line[5:].strip()))
                    except ValueError:
                        pass
        elif body.strip():
            payloads = [json.loads(body)]
        else:
            payloads = []
        replies = []
        for payload in payloads:
            if isinstance(payload, dict) and payload.get("id") is not None and isinstance(payload.get("method"), str):
                # A server request (ping): answer it and keep the stream going.
                self._send({"jsonrpc": "2.0", "id": payload["id"], "result": {}})
                continue
            replies.append(payload)
        return replies

    def _request(self, method, params):
        self._next_id += 1
        request_id = f"t3-handoff-{self._next_id}"
        replies = self._send({"jsonrpc": "2.0", "id": request_id, "method": method, "params": params})
        envelope = next((reply for reply in replies if isinstance(reply, dict) and reply.get("id") == request_id), None)
        if envelope is None or envelope.get("error") is not None:
            raise RuntimeError(f"T3 MCP {method} failed: {envelope and envelope.get('error')}")
        return envelope.get("result")

    def open(self):
        result = self._request("initialize", {
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {},
            "clientInfo": {"name": "t3-handoff", "version": "1.0.0"},
        })
        if isinstance(result, dict) and isinstance(result.get("protocolVersion"), str):
            self._protocol = result["protocolVersion"]
        self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})

    def call(self, tool, arguments):
        return self._request("tools/call", {"name": tool, "arguments": arguments})

    def close(self):
        if not self._session_id:
            return
        try:
            request = urllib.request.Request(self._endpoint, headers=self._headers(), method="DELETE")
            with urllib.request.urlopen(request, timeout=self._timeout):
                pass
        except OSError:
            pass


def _finished_thread_ids(permanent_thread_id):
    uri = (USERDATA / "statev2.sqlite").as_uri() + "?mode=ro"
    with closing(sqlite3.connect(uri, uri=True, timeout=2)) as db:
        return [row[0] for row in db.execute(FINISHED_THREADS, (permanent_thread_id,))]


def settle_finished_threads(permanent_thread_id):
    """Settle background threads launched by another thread that finished without being settled.

    T3 sends the launching thread a message when a thread it launched ends; the permanent thread's
    next model call runs this before answering, so a finished thread settles on its own. Returns
    the settled thread ids.
    """
    endpoint = os.environ.get("T3_ACP_MCP_ENDPOINT")
    authorization = os.environ.get("T3_ACP_MCP_AUTHORIZATION")
    if not endpoint or not authorization:
        logger.warning("t3-handoff: not settling threads, T3's MCP endpoint is not in the environment")
        return []
    try:
        thread_ids = _finished_thread_ids(permanent_thread_id)
    except (OSError, ValueError, sqlite3.Error) as error:
        logger.warning("t3-handoff: reading finished threads failed: %r", error)
        return []
    if not thread_ids:
        return []
    settled = []
    session = _McpSession(endpoint, authorization)
    try:
        session.open()
        for thread_id in thread_ids:
            try:
                result = session.call("t3_thread_organize", {"threadId": thread_id, "action": "settle"})
            except RuntimeError as error:  # T3 answered with an error; the next thread may still settle
                logger.warning("t3-handoff: settling %s failed: %s", thread_id, error)
                continue
            if isinstance(result, dict) and result.get("isError"):
                logger.warning("t3-handoff: T3 refused to settle %s: %s", thread_id, result.get("content"))
                continue
            settled.append(thread_id)
    except Exception as error:  # a settlement problem must never break the model call
        logger.warning("t3-handoff: settling threads failed: %r", error)
    finally:
        session.close()
    return settled


def on_pre_llm_call(session_id="", **_):
    if not _permanent(session_id):
        return None
    try:
        permanent_thread_id = json.loads((USERDATA / "settings.json").read_text()).get("permanentThreadId")
    except (OSError, ValueError):
        permanent_thread_id = None
    if permanent_thread_id:
        settle_finished_threads(permanent_thread_id)
    try:
        return {"context": RULE + _machines()}
    except (OSError, ValueError, sqlite3.Error) as error:
        logger.warning("t3-handoff: no machine advice: %r", error)
        return {"context": RULE}


def register(ctx):
    ctx.register_hook("pre_tool_call", on_pre_tool_call)
    ctx.register_hook("pre_llm_call", on_pre_llm_call)
