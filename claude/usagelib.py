"""One reading of Claude's numbers for the status line, the tab bar and the Agents list.
Claude Code's own figures win: the status line writes them per terminal and per account, and nothing here guesses a window size."""
import json, os, plistlib, time

HOME = os.path.expanduser("~")
STATE = f"{HOME}/.local/state/herdr-ctx"
LIMITS_FILE = f"{STATE}/_limits.json"
MAX_AGE = 6 * 3600


def _write(path, data):
    os.makedirs(STATE, exist_ok=True)
    json.dump(data, open(path + ".tmp", "w"))
    os.replace(path + ".tmp", path)


def save_session(term, data):
    """data: used (0..1 or None), window, tokens, cost, model, session. Written by the status line."""
    _write(f"{STATE}/{term}.json", {**data, "at": time.time()})


def save_limits(rate):
    """rate: Claude's `rate_limits` object (five_hour / seven_day). Pro, Max and Ultra plans only."""
    windows = {}
    for src, wid in (("five_hour", "session"), ("seven_day", "weekly_all")):
        w = (rate or {}).get(src) or {}
        if w.get("used_percentage") is not None:
            windows[wid] = {"used": w["used_percentage"] / 100, "resets": (w.get("resets_at") or 0) * 1000 or None}
    if windows:
        _write(LIMITS_FILE, {"windows": windows, "at": time.time()})


def session(term):
    """What Claude last reported for this terminal, or None (no session, stale, or no figure yet)."""
    try:
        d = json.load(open(f"{STATE}/{term}.json"))
    except Exception:
        return None
    if d.get("used") is None or time.time() - d.get("at", 0) > MAX_AGE:
        return None
    return d


def _codenotch():
    prefs = plistlib.load(open(f"{HOME}/Library/Preferences/com.vinz.codenotch.plist", "rb"))
    claude = next(r for r in json.loads(prefs["lastGoodReadings"]) if r.get("id") == "claude")
    at = claude.get("fetchedAt", 0) + 978307200
    return at, {w["id"]: {"used": w["usedFraction"], "resets": (w["resetsAt"] + 978307200) * 1000}
                for w in claude["windows"]}


def limits():
    """{"session": {used, resets(ms)}, "weekly_all": {...}} from whichever source read most recently:
    Claude's own rate_limits (status line) or Codenotch. A window past its reset reads 0 with no reset time."""
    sources = []
    try:
        d = json.load(open(LIMITS_FILE))
        sources.append((d["at"], d["windows"]))
    except Exception:
        pass
    try:
        sources.append(_codenotch())
    except Exception:
        pass
    if not sources:
        return {}
    sources.sort(key=lambda s: s[0], reverse=True)
    merged = {}
    for _, windows in reversed(sources):  # newest last, so it overrides
        merged.update(windows)
    now = time.time() * 1000
    return {k: ({"used": 0, "resets": None} if v.get("resets") and v["resets"] < now else v) for k, v in merged.items()}


# ---- Kiro and Codex: no status line hook, so read what each writes to disk. -------------------------------------
# A terminal is tied to its agent through the process: its environment carries HC_TERMINAL_ID.
import glob, re, subprocess


def _tail_lines(path, size=2 * 1024 * 1024):
    with open(path, "rb") as f:
        f.seek(max(0, os.path.getsize(path) - size))
        return f.read().decode("utf-8", "ignore").splitlines()


def _terminal_of(pid):
    try:
        out = subprocess.run(["ps", "eww", "-p", str(pid)], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return None
    m = re.search(r"\bHC_TERMINAL_ID=(\S+)", out)
    return m.group(1) if m else None


def _alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except Exception:
        return False


def kiro_sessions():
    """{terminal: {agent, used, credits, model}} for live Kiro (v3) sessions: the % Kiro itself reports (contextUsage)
    and the credits the session has spent (creditSplit), from the session's messages.jsonl."""
    out = {}
    for lock in glob.glob(f"{HOME}/.kiro/sessions/*/sess_*/.lock"):
        try:
            pid = json.load(open(lock))["pid"]
        except Exception:
            continue
        if not _alive(pid):
            continue
        term = _terminal_of(pid)
        if not term:
            continue
        folder = os.path.dirname(lock)
        used = credits = None
        try:
            for line in reversed(_tail_lines(f"{folder}/messages.jsonl")):
                if '"session_metadata"' not in line:
                    continue
                p = json.loads(line).get("payload") or {}
                if p.get("key") == "contextUsage" and used is None:
                    used = (p.get("value") or {}).get("usagePercentage")
                elif p.get("key") == "creditSplit" and credits is None:
                    credits = sum(v for v in (p.get("value") or {}).values() if isinstance(v, (int, float)))
                if used is not None and credits is not None:
                    break
        except Exception:
            continue
        model = None
        try:
            model = json.load(open(f"{folder}/session.json")).get("modelId")
        except Exception:
            pass
        if used is not None:
            out[term] = {"agent": "kiro", "used": used / 100, "credits": credits, "model": model}
    return out


def kiro_plan():
    """The plan's monthly credits (Codenotch): {"credits": {used, resets, spent, label}}."""
    prefs = plistlib.load(open(f"{HOME}/Library/Preferences/com.vinz.codenotch.plist", "rb"))
    kiro = next(r for r in json.loads(prefs["lastGoodReadings"]) if r.get("id") == "kiro")
    w = next(w for w in kiro["windows"] if w["id"] == "credits")
    return {"credits": {"used": w["usedFraction"], "resets": (w["resetsAt"] + 978307200) * 1000, "spent": w.get("used")}}


CODEX_BASELINE = 12000  # Codex counts this many tokens as always used (prompts, tools, room to compact)


def _rollout_cwd(path):
    try:
        with open(path, encoding="utf-8", errors="ignore") as f:
            return (json.loads(f.readline()).get("payload") or {}).get("cwd")
    except Exception:
        return None


def _codex_rollouts():
    return sorted(glob.glob(f"{HOME}/.codex/sessions/*/*/*/rollout-*.jsonl"), key=os.path.getmtime, reverse=True)


def _codex_reading(path):
    """(info, rate_limits) from the last token_count events of a rollout."""
    info = rate = None
    for line in reversed(_tail_lines(path)):
        if '"token_count"' not in line:
            continue
        try:
            p = json.loads(line).get("payload") or {}
        except Exception:
            continue
        if p.get("type") != "token_count":
            continue
        info = info or p.get("info")
        rate = rate or p.get("rate_limits")
        if info and rate:
            break
    return info, rate


def _codex_windows(rate):
    out = {}
    for w in ((rate or {}).get("primary"), (rate or {}).get("secondary")):
        if not w or w.get("used_percent") is None:
            continue
        wid = "session" if (w.get("window_minutes") or 0) <= 360 else "weekly_all"
        resets = (w.get("resets_at") or 0) * 1000 or None
        out[wid] = ({"used": 0, "resets": None} if resets and resets < time.time() * 1000
                    else {"used": w["used_percent"] / 100, "resets": resets})
    return out


def codex_sessions():
    """{terminal: {agent, used, tokens, window, limits}} for running Codex: context as Codex's own footer computes it
    (12k baseline, last request), limits from its rate_limits."""
    try:
        ps = subprocess.run(["ps", "-axo", "pid=,command="], capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return {}
    rollouts = None
    out = {}
    for line in ps.splitlines():
        m = re.match(r"\s*(\d+)\s+(\S+)", line)
        if not m or not re.search(r"(^|/)codex[\w.-]*$", m.group(2)):
            continue
        pid, term = int(m.group(1)), _terminal_of(m.group(1))
        if not term or term in out:
            continue
        path = None
        try:
            lsof = subprocess.run(["lsof", "-p", str(pid), "-Fn"], capture_output=True, text=True, timeout=5).stdout
            path = next((l[1:] for l in lsof.splitlines() if "/.codex/sessions/" in l and "rollout-" in l), None)
            cwd = next((lsof.splitlines()[i + 1][1:] for i, l in enumerate(lsof.splitlines()[:-1]) if l == "fcwd"), None)
        except Exception:
            cwd = None
        if not path and cwd:  # no open handle: the newest rollout that started in this folder
            rollouts = rollouts if rollouts is not None else _codex_rollouts()[:40]
            path = next((r for r in rollouts if _rollout_cwd(r) == cwd), None)
        if not path:
            continue
        info, rate = _codex_reading(path)
        window = (info or {}).get("model_context_window")
        last = ((info or {}).get("last_token_usage") or {}).get("total_tokens")
        if not window or last is None or window <= CODEX_BASELINE:
            continue
        effective = window - CODEX_BASELINE
        out[term] = {"agent": "codex", "used": min(1, max(0, (last - CODEX_BASELINE) / effective)),
                     "tokens": last, "window": window, "limits": _codex_windows(rate)}
    return out


def agent_session(term, program):
    """The session of whatever agent runs in this terminal: Claude's file, or Kiro / Codex read from disk."""
    if "kiro" in program:
        return kiro_sessions().get(term)
    if "codex" in program:
        return codex_sessions().get(term)
    s = session(term)
    return {**s, "agent": "claude"} if s else None
