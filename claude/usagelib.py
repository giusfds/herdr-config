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
