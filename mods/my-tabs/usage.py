#!/usr/bin/env python3
"""Prints JSON for the tab-bar usage chip: Claude plan limits (from Codenotch) and the session of a terminal.
usage.py <terminal id> <cwd>"""
import glob, json, os, plistlib, re, sys

out = {}
home = os.path.expanduser("~")

# Plan limits: Codenotch keeps its last good readings in its prefs. Times are seconds since 2001.
try:
    prefs = plistlib.load(open(f"{home}/Library/Preferences/com.vinz.codenotch.plist", "rb"))
    for r in json.loads(prefs["lastGoodReadings"]):
        if r.get("id") == "claude":
            out["plan"] = {w["id"]: {"used": w["usedFraction"], "resets": (w["resetsAt"] + 978307200) * 1000,
                                     "label": w.get("label")} for w in r["windows"]}
except Exception:
    pass

# Session: transcript from the subagent hook's state, else the newest transcript for that folder.
term, cwd = (sys.argv[1:] + ["", ""])[:2]
path = None
try:
    path = json.load(open(f"{home}/.local/state/herdr-subagents/{term}.json")).get("transcript")
except Exception:
    pass
if not path and cwd:
    found = glob.glob(f"{home}/.claude/projects/{re.sub(r'[^A-Za-z0-9]', '-', cwd)}/*.jsonl")
    path = max(found, key=os.path.getmtime, default=None)
if path and os.path.exists(path):
    seen, total_in, total_out, last, model = set(), 0, 0, None, None
    with open(path, encoding="utf-8", errors="ignore") as f:
        for line in f:
            if '"usage"' not in line:
                continue
            try:
                m = json.loads(line).get("message") or {}
            except Exception:
                continue
            u = m.get("usage")
            if not u or m.get("id") in seen:
                continue
            seen.add(m.get("id"))
            last, model = u, m.get("model") or model
            total_in += u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("cache_read_input_tokens", 0)
            total_out += u.get("output_tokens", 0)
    if last:
        ctx = last.get("input_tokens", 0) + last.get("cache_creation_input_tokens", 0) + last.get("cache_read_input_tokens", 0)
        # ponytail: window guessed (200k unless already past it); read the real one if Claude starts logging it.
        window = 1_000_000 if ctx > 200_000 or "[1m]" in (model or "") else 200_000
        out["session"] = {"context": ctx, "window": window, "input": total_in, "output": total_out, "model": model}
        # Claude's own % (written by claude/statusline.py) beats the window guess above.
        try:
            st = json.load(open(f"{home}/.local/state/herdr-ctx/{term}.json"))
            if st.get("used") and st.get("session") == os.path.basename(path)[:-6]:
                w = st.get("window") or round(ctx / st["used"])
                out["session"].update(window=w, context=round(st["used"] * w))
        except Exception:
            pass

print(json.dumps(out))
