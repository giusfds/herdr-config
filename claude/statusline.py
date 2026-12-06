#!/usr/bin/env python3
"""Claude Code status line: modelo · pasta (branch) · Contexto % · 5h % · Semana %.
Limites do plano vêm do Codenotch (mesma fonte do herdr, ver ~/.config/herdr-app/mods/my-tabs/usage.py)."""
import json, os, plistlib, subprocess, sys, time

d = json.load(sys.stdin)
home = os.path.expanduser("~")
DIM, RESET = "\033[2m", "\033[0m"


def pct(label, x):
    color = "\033[31m" if x >= 0.9 else "\033[33m" if x >= 0.7 else "\033[32m"
    return f"{DIM}{label}{RESET} {color}{round(x * 100)}%{RESET}"


cwd = (d.get("workspace") or {}).get("current_dir") or d.get("cwd") or os.getcwd()
parts = [f"\033[36m{(d.get('model') or {}).get('display_name', '?')}{RESET}"]
folder = "~" if cwd == home else os.path.basename(cwd)
branch = subprocess.run(["git", "-C", cwd, "branch", "--show-current"], capture_output=True, text=True).stdout.strip()
parts.append(f"{folder} {DIM}({branch}){RESET}" if branch else folder)

# Contexto: o Claude Code manda a %; versões antigas não, então lê o último uso do transcript.
cw = d.get("context_window") or {}
frac = cw["used_percentage"] / 100 if cw.get("used_percentage") is not None else None
if frac is None:
    last = None
    try:
        for line in open(d.get("transcript_path") or "", encoding="utf-8", errors="ignore"):
            if '"usage"' in line:
                u = (json.loads(line).get("message") or {}).get("usage")
                last = u or last
    except Exception:
        pass
    if last:
        used = sum(last.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
        model = (d.get("model") or {}).get("id", "")
        frac = used / (1_000_000 if used > 200_000 or "[1m]" in model else 200_000)
if frac is not None:
    parts.append(pct("Contexto", frac))
    # Dentro do herdr: deixa a % para a lista de agentes (mods/my-side/ctx.py).
    term = os.environ.get("HC_TERMINAL_ID")
    if term:
        state = f"{home}/.local/state/herdr-ctx"
        os.makedirs(state, exist_ok=True)
        size = cw.get("context_window_size")
        json.dump({"used": frac, "window": size, "session": d.get("session_id"), "at": time.time()}, open(f"{state}/{term}.json.tmp", "w"))
        os.replace(f"{state}/{term}.json.tmp", f"{state}/{term}.json")

try:
    prefs = plistlib.load(open(f"{home}/Library/Preferences/com.vinz.codenotch.plist", "rb"))
    claude = next(r for r in json.loads(prefs["lastGoodReadings"]) if r.get("id") == "claude")
    windows = {w["id"]: w["usedFraction"] for w in claude["windows"]}
    for wid, label in (("session", "5h"), ("weekly_all", "Semana")):
        if wid in windows:
            parts.append(pct(label, windows[wid]))
except Exception:
    pass

print(f" {DIM}·{RESET} ".join(parts))
