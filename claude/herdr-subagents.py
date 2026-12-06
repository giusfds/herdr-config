#!/usr/bin/env python3
"""Claude hook: record in-process subagents per herdr terminal so the herdr sidebar can list them."""
import json, os, sys, time

term = os.environ.get("HC_TERMINAL_ID")
if not term:
    sys.exit(0)
d = json.load(sys.stdin)
event = d.get("hook_event_name")
folder = os.path.expanduser("~/.local/state/herdr-subagents")
os.makedirs(folder, exist_ok=True)
path = os.path.join(folder, term + ".json")
try:
    state = json.load(open(path))
except Exception:
    state = {}
if state.get("session") != d.get("session_id") or event == "SessionStart":
    state = {"session": d.get("session_id"), "agents": {}}
if d.get("transcript_path") and not d.get("agent_id"):
    state["transcript"] = d["transcript_path"]
aid = d.get("agent_id")
if event == "SubagentStart" and aid:
    state["agents"][aid] = {"type": d.get("agent_type") or "agent", "since": int(time.time() * 1000)}
elif event == "SubagentStop" and aid:
    state["agents"].pop(aid, None)
tmp = path + ".tmp"
json.dump(state, open(tmp, "w"))
os.replace(tmp, path)
