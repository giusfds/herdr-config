#!/usr/bin/env python3
"""Prints JSON for the tab-bar usage chip: {"session": {...}|null, "plan": [{"label", "used", "resets"}]}.
usage.py <terminal id> <program key>. Same numbers as each agent's own display (claude/usagelib.py)."""
import json, os, sys

sys.path.insert(0, os.path.join(os.path.expanduser("~/.config/herdr-app"), "claude"))
import usagelib

term = sys.argv[1] if len(sys.argv) > 1 else ""
program = (sys.argv[2] if len(sys.argv) > 2 else "").lower()
out = {"session": None, "plan": []}
s = term and usagelib.agent_session(term, program)
if s:
    out["session"] = {k: s.get(k) for k in ("agent", "used", "tokens", "window", "cost", "credits", "model")}

windows = {}
try:
    if "kiro" in program:
        c = usagelib.kiro_plan()["credits"]
        out["plan"].append({"label": "Créditos", "used": c["used"], "resets": c["resets"], "spent": c.get("spent")})
    elif "codex" in program and s:
        windows = s.get("limits") or {}
    else:
        windows = usagelib.limits()
except Exception:
    pass
for wid, label in (("session", "5h"), ("weekly_all", "Semana")):
    if wid in windows:
        out["plan"].append({"label": label, **windows[wid]})
print(json.dumps(out))
