#!/usr/bin/env python3
"""Prints JSON for the tab-bar usage chip: plan limits and the Claude session of a terminal.
usage.py <terminal id>. Same numbers as Claude's status line (claude/usagelib.py)."""
import json, os, sys

sys.path.insert(0, os.path.join(os.path.expanduser("~/.config/herdr-app"), "claude"))
import usagelib

out = {}
try:
    out["plan"] = usagelib.limits()
except Exception:
    pass
term = sys.argv[1] if len(sys.argv) > 1 else ""
s = term and usagelib.session(term)
if s:
    out["session"] = {"used": s["used"], "tokens": s.get("tokens"), "window": s.get("window"),
                      "cost": s.get("cost"), "model": s.get("model")}
print(json.dumps(out))
