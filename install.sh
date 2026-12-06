#!/bin/sh
# Set up this Herdr config on a new Mac:
# See README for checking the repo out into ~/.config/herdr-app.
# Run from ~/.config/herdr-app after the repo is checked out there.
set -e
cd "$(dirname "$0")"

# Codenotch-like alerts, from macOS system sounds (not redistributed here).
mkdir -p sounds
afconvert -f WAVE -d LEI16 /System/Library/Sounds/Glass.aiff sounds/done.wav
afconvert -f WAVE -d LEI16 /System/Library/Sounds/Funk.aiff sounds/blocked.wav

# Claude Code hook that lists in-process subagents in the sidebar.
mkdir -p ~/.claude/hooks
ln -sf "$PWD/claude/herdr-subagents.py" ~/.claude/hooks/herdr-subagents.py
python3 - <<'EOF'
import json, os
p = os.path.expanduser("~/.claude/settings.json")
d = json.load(open(p)) if os.path.exists(p) else {}
h = d.setdefault("hooks", {})
cmd = {"type": "command", "command": "python3 ~/.claude/hooks/herdr-subagents.py", "timeout": 5}
for ev in ["SubagentStart", "SubagentStop", "SessionStart"]:
    lst = h.setdefault(ev, [])
    if not any("herdr-subagents" in x.get("command", "") for g in lst for x in g.get("hooks", [])):
        lst.append({"hooks": [cmd]})
json.dump(d, open(p, "w"), indent=2)
EOF

herdr-app do layout.switch '{"name":"mine"}' >/dev/null 2>&1 || echo "Open Herdr and pick the 'mine' layout (ctrl-shift-l)."
echo "Herdr config installed."
