#!/usr/bin/env python3
"""Context use per Herdr agent, for the Agents list: {"t3": 0.47, "t3~<subagent id>": 0.12}.
Main agents: what the Claude status line wrote (claude/statusline.py). Subagents: their own transcripts."""
import glob, json, os, time

home = os.path.expanduser("~")
state = f"{home}/.local/state"
out, windows = {}, {}

for p in glob.glob(f"{state}/herdr-ctx/*.json"):
    try:
        d = json.load(open(p))
    except Exception:
        continue
    if time.time() - d.get("at", 0) < 6 * 3600:
        term = os.path.basename(p)[:-5]
        out[term] = d["used"]
        windows[term] = d.get("window")


def last_used(path):
    # Only the tail: transcripts grow to many MB and the last usage is near the end.
    with open(path, "rb") as f:
        f.seek(max(0, os.path.getsize(path) - 512 * 1024))
        lines = f.read().decode("utf-8", "ignore").splitlines()
    for line in reversed(lines):
        if '"usage"' not in line:
            continue
        try:
            u = (json.loads(line).get("message") or {}).get("usage")
        except Exception:
            continue
        if u:
            return sum(u.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
    return None


for p in glob.glob(f"{state}/herdr-subagents/*.json"):
    try:
        d = json.load(open(p))
    except Exception:
        continue
    term = os.path.basename(p)[:-5]
    for aid in d.get("agents", {}):
        found = glob.glob(f"{home}/.claude/projects/*/{d.get('session')}/subagents/agent-{aid}.jsonl")
        used = found and last_used(found[0])
        if used:
            # shortcut: subagent window = its parent's (else 200k/1M guess); exact only if Claude logs it.
            window = windows.get(term) or (1_000_000 if used > 200_000 else 200_000)
            out[f"{term}~{aid}"] = used / window

print(json.dumps(out))
