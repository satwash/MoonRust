#!/bin/bash
# `npm run shots`: waits for a night, then every 60 s takes a screenshot into ~/moonrust-shots/<night>/
# (outside the repo: the screen can show anything) and saves the text of the four tmux panes under
# runs/<night>/panes/. Stops 2 shots after MORNING_REPORT.md or finished.json appears, or when the disk
# is nearly full. Runs no git command.
set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd)
INTERVAL=${MOONRUST_SHOT_SECONDS:-60}
MIN_FREE_KB=$((2 * 1024 * 1024))
SHOTS_ROOT="$HOME/moonrust-shots"

log() { printf '%s shots: %s\n' "$(date +%H:%M:%S)" "$1"; }
helper() { node --env-file-if-exists="$ROOT/.env" "$ROOT/src/tools/shotLog.ts" "$@"; }

log "waiting for a night"
while :; do
  current=$(helper running)
  status=$?
  [ "$status" -eq 0 ] && break
  # 3 is "no night yet"; anything else will not get better by waiting.
  [ "$status" -eq 3 ] || exit "$status"
  sleep 2
done
read -r night run_dir <<<"$current"

shots_dir="$SHOTS_ROOT/$night"
mkdir -p "$shots_dir" || exit 1
trap 'exit 130' INT TERM HUP
trap 'helper keep "$night"' EXIT
# Keeps the display awake for as long as this script runs.
caffeinate -d -w $$ &
log "night $night: a shot every $INTERVAL s into ~/moonrust-shots/$night"

take_shot() {
  local file="$shots_dir/$1.jpg"
  if screencapture -x -m -t jpg "$file" && [ -s "$file" ]; then
    helper shot "$night" "$file"
  else
    log "screencapture failed (is Screen Recording allowed for this terminal?)"
  fi
}

no_tmux_said=""
take_panes() {
  local n=0 name text
  if ! tmux has-session -t =moonrust 2>/dev/null; then
    [ -n "$no_tmux_said" ] || log "no tmux session moonrust: skipping the pane text"
    no_tmux_said=1
    return
  fi
  for name in omega tirion watchmen procs; do
    n=$((n + 1))
    # -J joins wrapped rows, so that a path or key split by the pane edge is still redacted.
    text=$(tmux capture-pane -p -J -t "moonrust:1.$n") || continue
    printf '%s\n' "$text" | helper pane "$night" "$1" "$name"
  done
}

after=0
reason=""
while :; do
  free=$(df -Pk "$shots_dir" | awk 'NR == 2 { print $4 }')
  if [ -n "$free" ] && [ "$free" -lt "$MIN_FREE_KB" ]; then
    reason="free disk under 2 GB"
    break
  fi
  ended=""
  [ -f "$run_dir/finished.json" ] && ended="finished.json"
  [ -f "$run_dir/MORNING_REPORT.md" ] && ended="MORNING_REPORT.md"
  stamp=$(date +%H%M%S)
  take_shot "$stamp"
  take_panes "$stamp"
  if [ -n "$ended" ]; then
    after=$((after + 1))
    if [ "$after" -ge 2 ]; then
      reason="2 shots after $ended appeared"
      break
    fi
  fi
  # Waited for in the background, so that a signal is acted on at once.
  sleep "$INTERVAL" &
  wait $!
done

log "stopping: $reason"
helper stop "$night" "$reason"
