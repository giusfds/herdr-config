#!/usr/bin/env python3
"""Summarize a Claude subagent transcript as JSON for the subagent-view mod.
read.py <session id> <agent id>  ->  {"path", "events": [{"kind", "text"}], "done"}"""
import glob, json, os, sys

session, agent = sys.argv[1], sys.argv[2]
found = glob.glob(os.path.expanduser(f"~/.claude/projects/*/{session}/subagents/agent-{agent}.jsonl"))
if not found:
    print(json.dumps({"events": [], "missing": True}))
    sys.exit(0)

def short(x, n):
    x = " ".join(str(x).split())
    return x if len(x) <= n else x[: n - 1] + "…"

events = []
for line in open(found[0], encoding="utf-8", errors="ignore"):
    try:
        d = json.loads(line)
    except Exception:
        continue
    if d.get("type") not in ("user", "assistant") or d.get("isMeta"):
        continue
    content = (d.get("message") or {}).get("content")
    if isinstance(content, str):
        content = [{"type": "text", "text": content}]
    for c in content or []:
        kind = c.get("type")
        if kind == "text" and c.get("text", "").strip() and not c["text"].lstrip().startswith("<system-reminder>"):
            events.append({"kind": "prompt" if d["type"] == "user" else "text", "text": c["text"].strip()[:4000]})
        elif kind == "tool_use":
            inp = c.get("input") or {}
            arg = inp.get("command") or inp.get("file_path") or inp.get("pattern") or inp.get("description") or inp.get("message") or inp
            events.append({"kind": "tool", "text": f"{c.get('name')}  {short(arg, 160)}"})
        elif kind == "tool_result":
            res = c.get("content")
            if isinstance(res, list):
                res = " ".join(x.get("text", "") for x in res if isinstance(x, dict))
            events.append({"kind": "result", "text": short(res or "", 220)})

# ponytail: last 150 events only; a full scroll-back viewer if long runs need it.
print(json.dumps({"path": found[0], "events": events[-150:], "total": len(events)}))
