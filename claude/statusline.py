#!/usr/bin/env python3
"""Claude Code status line: modelo · pasta (branch) · Contexto % · 5h % · Semana %.
Os números são os do próprio Claude Code (context_window.used_percentage e rate_limits); o herdr lê os mesmos
valores por terminal (ver usagelib.py). Sem rate_limits (plano Team), os limites vêm do Codenotch."""
import json, os, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import usagelib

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

# Contexto: a % que o Claude Code calcula (da janela de auto-compactação). Sem ela (início da sessão, logo depois
# de /compact) não mostra nada em vez de chutar.
cw = d.get("context_window") or {}
frac = cw["used_percentage"] / 100 if cw.get("used_percentage") is not None else None
if frac is not None:
    parts.append(pct("Contexto", frac))
term = os.environ.get("HC_TERMINAL_ID")
if term:
    try:
        usagelib.save_session(term, {
            "used": frac, "window": cw.get("context_window_size"), "tokens": cw.get("total_input_tokens"),
            "cost": (d.get("cost") or {}).get("total_cost_usd"), "model": (d.get("model") or {}).get("id"),
            "session": d.get("session_id"),
        })
    except Exception:
        pass
try:
    usagelib.save_limits(d.get("rate_limits"))
    lim = usagelib.limits()
    for wid, label in (("session", "5h"), ("weekly_all", "Semana")):
        if wid in lim:
            parts.append(pct(label, lim[wid]["used"]))
except Exception:
    pass

print(f" {DIM}·{RESET} ".join(parts))
