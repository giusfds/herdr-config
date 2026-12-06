#!/bin/sh
# Keep the Mac awake from the tab-bar coffee button.
# caffeinate.sh status|toggle  ->  prints "on" or "off"
pidfile="$HOME/.local/state/herdr-caffeinate.pid"
running() { [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; }

if [ "$1" = toggle ]; then
  if running; then
    kill "$(cat "$pidfile")" 2>/dev/null
    rm -f "$pidfile"
  else
    mkdir -p "$(dirname "$pidfile")"
    # -d display, -i idle, -s system (on AC power): screen and Mac stay on until toggled off.
    nohup /usr/bin/caffeinate -dis >/dev/null 2>&1 &
    echo $! > "$pidfile"
  fi
fi
running && echo on || echo off
