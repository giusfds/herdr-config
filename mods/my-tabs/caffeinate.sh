#!/bin/sh
# Keep the Mac awake from the tab-bar coffee button.
# caffeinate.sh status|toggle|on|off  ->  prints "on" or "off"
pidfile="$HOME/.local/state/herdr-caffeinate.pid"
running() { [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; }

start() {
  running && return
  mkdir -p "$(dirname "$pidfile")"
  # -d display, -i idle, -s system (on AC power): screen and Mac stay on until stopped.
  nohup /usr/bin/caffeinate -dis >/dev/null 2>&1 &
  echo $! > "$pidfile"
}
stop() {
  running && kill "$(cat "$pidfile")" 2>/dev/null
  rm -f "$pidfile"
}

case "$1" in
  on) start ;;
  off) stop ;;
  toggle) if running; then stop; else start; fi ;;
esac
running && echo on || echo off
