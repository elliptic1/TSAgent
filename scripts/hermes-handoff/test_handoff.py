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
               " (thread_id, active_provider_thread_id, payload_json)")
    db.execute("CREATE TABLE orchestration_v2_projection_provider_threads"
               " (provider_thread_id, driver, payload_json)")
    for thread, driver in (("chat", "acpRegistry"), ("other", "acpRegistry"), ("claude", "claudeAgent")):
        db.execute("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?)",
                   (f"t-{thread}", f"p-{thread}", json.dumps({"modelSelection": MODEL})))
        db.execute("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?)",
                   (f"p-{thread}", driver, json.dumps({"nativeThreadRef": {"nativeId": thread}})))
    db.commit()
    permanent("t-chat")

    # The permanent thread cannot work, by any route.
    for tool in ("terminal", "read_file", "execute_code", "delegate_task", "browser_cdp", "web_search",
                 "mcp__openkeylet__items_search", T3 + "preview_open", T3 + "t3_thread_wait",
                 T3 + "delegate_task", T3 + "tool_call", "mcp__other__t3_thread_launch"):
        assert call(tool) == "block", tool
    # Subagents and compacted sessions keep the conversation's id.
    assert call("terminal", session="child", conversation_id="chat") == "block"

    # It can hand off, on its own model unless one was chosen.
    launch = handoff.on_pre_tool_call(tool_name=T3 + "t3_thread_launch", args={"title": "x"}, session_id="chat")
    assert launch == {"action": "modify", "args": {"modelSelection": MODEL}}
    assert call(T3 + "t3_thread_launch", args={"modelSelection": {"instanceId": "claudeAgent"}}) is None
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
print("ok")
