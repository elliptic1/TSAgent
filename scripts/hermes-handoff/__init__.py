"""Hermes plugin: T3 Code's permanent thread hands every task to a background thread.

Hermes runs its own terminal, file and web tools, where T3 cannot refuse them, so the rule lives in
Hermes's `pre_tool_call` hook. It covers only the Hermes session behind T3's `permanentThreadId`
setting: moving or clearing the permanent thread in T3 moves or clears the rule.

Install: ln -s <checkout>/scripts/hermes-handoff ~/.hermes/plugins/t3-handoff
         hermes plugins enable t3-handoff
"""
import json
import re
import sqlite3
import threading
from contextlib import closing
from pathlib import Path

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

RULE = (
    "[Permanent thread: hand off, then stop] The user sends many messages in a row here, so never do "
    "or investigate a task in this thread; every tool except handing off is refused. If this message "
    "asks for anything to be done, checked or found out, call t3_thread_launch now, once per task "
    "(t3_thread_send instead when it continues a thread already on it). Put everything that thread "
    "needs in the message: the user's words, the context from this conversation, project paths. It "
    "decides by itself whether to start stronger threads, so leave out modelSelection unless the user "
    "names a model. Then reply in one or two sentences with the thread's link. Only say work is "
    "handed off after the launch or send succeeded. Answer directly only for small talk, a question "
    "this conversation already answers, or a quick look at how a thread is going."
)

_lock = threading.Lock()
_last = None  # the permanent thread as last read, kept while T3's files are briefly unreadable
_lookups = ("", 0)  # turn id, lookups made in it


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


def on_pre_tool_call(tool_name="", args=None, session_id="", conversation_id="", turn_id="", **_):
    global _lookups
    # The conversation id outlives compaction and covers Hermes's own subagents.
    permanent = _permanent(session_id, conversation_id)
    if permanent is None or tool_name in HERMES_TOOLS:
        return None
    match = T3_TOOL.fullmatch(tool_name)
    tool = match[1] if match else ""
    if tool == "t3_thread_launch" and not (args or {}).get("modelSelection"):
        # T3 would start the project's default coding model; the owner of the task runs on ours.
        return {"action": "modify", "args": {"modelSelection": permanent[1]}}
    if tool in HANDOFF:
        return None
    if tool in LOOKUPS:
        with _lock:
            turn, count = _lookups
            count = count + 1 if turn == turn_id else 1
            _lookups = (turn_id, count)
        if count <= MAX_LOOKUPS:
            return None
    return {
        "action": "block",
        "message": f"Not run: {tool or tool_name} is refused in the permanent thread, which only hands work "
        "off. Call t3_thread_launch with the task and all its context (or t3_thread_send to the thread "
        "already on it), then reply with the link. Do not try other tools.",
    }


def on_pre_llm_call(session_id="", **_):
    return {"context": RULE} if _permanent(session_id) else None


def register(ctx):
    ctx.register_hook("pre_tool_call", on_pre_tool_call)
    ctx.register_hook("pre_llm_call", on_pre_llm_call)
