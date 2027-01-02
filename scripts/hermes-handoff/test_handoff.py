#!/usr/bin/env python3
"""Self-check: python3 scripts/hermes-handoff/test_handoff.py"""
import importlib.util
import json
import sqlite3
import tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("handoff", Path(__file__).with_name("__init__.py"))
handoff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handoff)

MODEL = {"instanceId": "hermes", "model": "deepinfra:deepseek"}
T3 = "mcp__editor_t3_code_108e75a8__"


def permanent(thread_id):
    (handoff.USERDATA / "settings.json").write_text(json.dumps({"permanentThreadId": thread_id}))


def call(tool, session="chat", turn="1", **kwargs):
    result = handoff.on_pre_tool_call(tool_name=tool, session_id=session, turn_id=turn, **kwargs)
    return result and result["action"]


with tempfile.TemporaryDirectory() as home:
    handoff.USERDATA = Path(home)
    db = sqlite3.connect(Path(home) / "statev2.sqlite")
    db.execute("CREATE TABLE orchestration_v2_projection_threads"
               " (thread_id, active_provider_thread_id, payload_json, deleted_at, archived_at)")
    db.execute("CREATE TABLE orchestration_v2_projection_provider_threads"
               " (provider_thread_id, driver, payload_json)")
    for thread, driver in (("chat", "acpRegistry"), ("other", "acpRegistry"), ("claude", "claudeAgent")):
        db.execute("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, NULL, NULL)",
                   (f"t-{thread}", f"p-{thread}", json.dumps({"modelSelection": MODEL})))
        db.execute("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?)",
                   (f"p-{thread}", driver, json.dumps({"nativeThreadRef": {"nativeId": thread}})))
    db.execute("CREATE TABLE orchestration_v2_projection_runs"
               " (run_id, thread_id, status, completed_at, ordinal)")
    db.execute("CREATE TABLE orchestration_v2_projection_messages"
               " (message_id, thread_id, role, payload_json)")
    db.execute("CREATE TABLE orchestration_v2_projection_runtime_requests (thread_id, status)")
    db.execute("CREATE TABLE projection_projects (project_id, title, workspace_root, deleted_at, archived_at)")
    for project in (("mac-ws", "workspace", "/Users/t/workspace"), ("mac-game", "game", "/Users/t/workspace/game"),
                    ("mac-scales", "scales practice", "/Users/t/x/scales-practice"),
                    ("mac-holo", "holodeck", "/Users/t/workspace/holodeck")):
        db.execute("INSERT INTO projection_projects VALUES (?, ?, ?, NULL, NULL)", project)
    db.commit()
    (Path(home) / "environment-id").write_text("mac\n")
    BOX = {"workspace": "/home/t/workspace", "folders": ["game", "neckwise"], "projects": [
        ["box-ws", "t3os workspace", "/home/t/workspace"], ["box-game", "Game", "/home/t/workspace/game"],
        ["box-scales", "scales practice", "/home/t/workspace/neckwise"]]}
    handoff._ask_box = lambda: BOX
    handoff.MAC_FOLDERS = (Path(home) / "workspace",)
    for folder in ("game", "holodeck", ".hidden"):
        (Path(home) / "workspace" / folder).mkdir(parents=True)
    permanent("t-chat")

    # The permanent thread cannot work, by any route.
    for tool in ("terminal", "read_file", "execute_code", "delegate_task", "browser_cdp", "web_search",
                 "mcp__openkeylet__items_search", T3 + "preview_open", T3 + "t3_thread_wait",
                 T3 + "delegate_task", T3 + "tool_call", "mcp__other__t3_thread_launch"):
        assert call(tool) == "block", tool
    # Subagents and compacted sessions keep the conversation's id.
    assert call("terminal", session="child", conversation_id="chat") == "block"

    # It can hand off, on Claude Opus 5.6 unless one was chosen (even though the permanent thread runs a different model).
    launch = handoff.on_pre_tool_call(tool_name=T3 + "t3_thread_launch", args={"title": "x"}, session_id="chat")
    on_box = {"notifyOnCompletion": True, "environmentId": handoff.T3OS, "projectId": "box-ws"}
    assert launch == {"action": "modify", "args": {**on_box, "modelSelection": handoff.LAUNCH_MODEL}}
    assert handoff.LAUNCH_MODEL == {"instanceId": "claudeAgent", "model": "claude-opus-5-6"}
    assert handoff.LAUNCH_FALLBACK_MODEL == {"instanceId": "claudeAgent", "model": "claude-sonnet-5-6"}
    chosen = handoff.on_pre_tool_call(tool_name=T3 + "t3_thread_launch", session_id="chat",
                                      args={"modelSelection": {"instanceId": "claudeAgent"}})
    assert chosen == {"action": "modify", "args": on_box}

    # Launches run on t3os, in its copy of the project; the Mac only when asked, or with the reason said.
    def place(**args):
        result = handoff.on_pre_tool_call(tool_name=T3 + "t3_thread_launch", args=args, session_id="chat")
        if result["action"] == "block":
            assert "environmentId mac" in result["message"], result
            return "block"
        return result["args"].get("environmentId"), result["args"].get("projectId")

    for wanted, project in (("game", "box-game"), ("mac-game", "box-game"), ("box-game", "box-game"),
                            ("mac-ws", "box-ws"), ("mac-scales", "box-scales")):
        assert place(projectId=wanted) == (handoff.T3OS, project), wanted
    assert place(projectId="game", environmentId=handoff.T3OS) == (handoff.T3OS, "box-game")
    assert place(scratch=True) == (handoff.T3OS, None)
    assert place(projectId="holodeck") == place(projectId="nowhere") == "block"
    assert place(attachments=[{}]) == place(workspaceStrategy={"type": "existing_worktree"}) == "block"
    assert place(projectId="holodeck", environmentId="mac") == (None, "mac-holo")
    assert place(environmentId="mac") == (None, None)
    advice = handoff._machines()
    assert "there: holodeck." in advice and "(game, neckwise)" in advice, advice
    handoff._ask_box = lambda: None
    assert place() == "block" and "not answering" in handoff._machines()
    assert place(environmentId="mac") == (None, None)
    handoff._ask_box = lambda: BOX

    # A call about a thread the Mac does not have goes to t3os; one about its own stays.
    remote = handoff.on_pre_tool_call(tool_name=T3 + "t3_thread_organize", session_id="chat",
                                      args={"threadId": "t-away", "action": "settle"})
    assert remote == {"action": "modify", "args": {"environmentId": handoff.T3OS}}
    assert call(T3 + "t3_thread_read", turn="away", args={"threadId": "t-away"}) == "modify"
    assert call(T3 + "t3_thread_send", args={"threadId": "t-other"}) is None
    assert call(T3 + "t3_thread_send") is None and call("tool_describe") is None

    # Lookups run out within a turn; handing off never does.
    reads = [call(T3 + "t3_thread_read", turn="2") for _ in range(handoff.MAX_LOOKUPS + 1)]
    assert reads == [None] * handoff.MAX_LOOKUPS + ["block"]
    assert call(T3 + "t3_thread_send", turn="2") is None
    assert call(T3 + "t3_thread_read", turn="3") is None

    # Every other thread is untouched.
    assert call("terminal", session="other") is None and call("terminal", session="") is None
    assert handoff.on_pre_llm_call(session_id="other") is None
    assert handoff.on_pre_llm_call(session_id="chat")["context"]

    # An unreadable T3 home keeps the last rule; T3's setting moves or clears it.
    (handoff.USERDATA / "settings.json").write_text("{")
    assert call("terminal") == "block" and call("terminal", session="other") is None
    permanent("t-other")
    assert call("terminal") is None and call("terminal", session="other") == "block"
    permanent("t-claude")
    assert call("terminal", session="claude") is None
    permanent(None)
    assert call("terminal") is None
    handoff._last = None

    # A finished thread another thread launched settles on the next model call, and only it.
    import os

    def add_thread(thread_id, payload, run_status="completed", completed_at="2026-12-30T00:00:00Z",
                   ordinal=1, user_message=False):
        db.execute("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, NULL, NULL)",
                   (thread_id, f"p-{thread_id}", json.dumps(payload)))
        db.execute("INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, ?, ?, ?)",
                   (f"r-{thread_id}", thread_id, run_status, completed_at, ordinal))
        if user_message:
            db.execute("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, 'user', ?)",
                       (f"m-{thread_id}", thread_id, json.dumps({"createdBy": "user"})))
        db.commit()

    add_thread("t-done", {"launchedByThreadId": "t-chat", "settledOverride": None})
    add_thread("t-refused", {"launchedByThreadId": "t-chat"}, completed_at="2026-12-29T00:00:00Z")
    add_thread("t-running", {"launchedByThreadId": "t-chat"}, run_status="running", completed_at=None)
    add_thread("t-pinned", {"launchedByThreadId": "t-chat", "pinnedAt": "2026-12-30T00:00:00Z"})
    add_thread("t-settled", {"launchedByThreadId": "t-chat", "settledOverride": "settled"})
    add_thread("t-user", {"launchedByThreadId": "t-chat"}, user_message=True)
    add_thread("t-mine", {"settledOverride": None})
    add_thread("t-subagent", {"launchedByThreadId": "t-chat",
                              "lineage": {"relationshipToParent": "subagent"}})

    calls = []

    class FakeSession:
        def __init__(self, endpoint, authorization, timeout=3.0):
            self.endpoint = endpoint

        def open(self):
            calls.append(("open", self.endpoint))

        def call(self, tool, arguments):
            calls.append((tool, arguments))
            return {"isError": arguments["threadId"] == "t-refused", "content": []}

        def close(self):
            calls.append(("close", None))

    real_session = handoff._McpSession
    handoff._McpSession = FakeSession
    os.environ["T3_ACP_MCP_ENDPOINT"] = "http://127.0.0.1:1/mcp"
    os.environ["T3_ACP_MCP_AUTHORIZATION"] = "Bearer test"
    try:
        settled = handoff.settle_finished_threads("t-chat")
    finally:
        handoff._McpSession = real_session
        del os.environ["T3_ACP_MCP_ENDPOINT"], os.environ["T3_ACP_MCP_AUTHORIZATION"]
    assert settled == ["t-done"], settled
    assert calls == [
        ("open", "http://127.0.0.1:1/mcp"),
        ("t3_thread_organize", {"threadId": "t-refused", "action": "settle"}),
        ("t3_thread_organize", {"threadId": "t-done", "action": "settle"}),
        ("close", None),
    ], calls
    # Without T3's endpoint in the environment the sweep is a quiet no-op.
    assert handoff.settle_finished_threads("t-chat") == []
print("ok")
