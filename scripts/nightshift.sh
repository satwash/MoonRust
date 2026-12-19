#!/bin/bash
# `npm run nightshift [-- --plug] [-- --budget <seconds>]`, run once before bed: preflight, the tmux viewer
# with screenshots, the night under `caffeinate -is`, and in the morning the proof, the time-lapse and the
# evidence pack. The plug is pulled only with --plug, the first moment the Porter is mid-port. A step that
# fails is logged in runs/<night>/nightshift.log and the rest goes on: the night never depends on the camera.
set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SHOTS_ROOT="$HOME/moonrust-shots"
POLL=${MOONRUST_POLL_SECONDS:-5}
SHOT=${MOONRUST_SHOT_SECONDS:-60}
START_TRIES=${MOONRUST_START_TRIES:-60}

worker=0
plug=0
budget=""
usage() {
  echo "usage: npm run nightshift -- [--plug] [--budget <seconds>]" >&2
  exit 2
}
while [ $# -gt 0 ]; do
  case $1 in
    --plug) plug=1 ;;
    --worker) worker=1 ;;
    --budget)
      [ $# -gt 1 ] && [[ $2 =~ ^[1-9][0-9]*$ ]] || usage
      budget=$2
      shift
      ;;
    *) usage ;;
  esac
  shift
done
[ -z "$budget" ] || export MOONRUST_NIGHT_BUDGET_SECONDS="$budget"

run() { node --env-file-if-exists="$ROOT/.env" "$ROOT/$1" "${@:2}"; }

if [ "$worker" = 0 ]; then
  if ! run src/preflight.ts --no-open; then
    echo "nightshift: not started: fix the ✗ lines above" >&2
    exit 1
  fi
  # Without a terminal on stdin show.sh only makes the session; it is attached below, to be filmed.
  env -u TMUX /bin/bash "$ROOT/scripts/show.sh" </dev/null || echo "nightshift: npm run show failed; going on" >&2
  if [ -t 0 ] && [ -t 1 ]; then
    again=(--worker)
    [ "$plug" = 0 ] || again+=(--plug)
    [ -z "$budget" ] || again+=(--budget "$budget")
    mkdir -p "$SHOTS_ROOT/.pending"
    nohup /bin/bash "$ROOT/scripts/nightshift.sh" "${again[@]}" >"$SHOTS_ROOT/.pending/nightshift.out" 2>&1 &
    if [ -n "${TMUX:-}" ]; then
      exec tmux switch-client -t =moonrust
    fi
    exec tmux attach-session -t =moonrust
  fi
fi

pending="$SHOTS_ROOT/.pending/$$"
mkdir -p "$pending" || exit 1
LOG="$pending/nightshift.log"
# step, then ok or fail, then what happened
log() { printf '%s %s %s: %s\n' "$(date +%H:%M:%S)" "$1" "$2" "${3//$HOME/~}" | tee -a "$LOG"; }
utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }

caffeinate -is -w $$ >/dev/null 2>&1 &
log preflight ok "no ✗"
if tmux has-session -t =moonrust >/dev/null 2>&1; then
  log show ok "tmux session moonrust"
else
  log show fail "no tmux session moonrust: no viewer and maybe no screenshots"
fi

recordings=()
# record <file> <seconds>: the whole screen, in the background. stdin stays open so that it is not stopped.
record() {
  local seconds=${MOONRUST_CLIP_SECONDS:-$2}
  sleep "$((seconds + 5))" 2>/dev/null | screencapture -v -V "$seconds" "$1" >/dev/null 2>&1 &
  recordings+=($!)
}

start_at=$(utc)
record "$pending/01-night-start.mov" 120

label=$(launchctl list 2>/dev/null | awk 'tolower($3) ~ /moonrust/ { print $3; exit }')
if [ -n "$label" ] && [ -z "$budget" ]; then
  if launchctl start "$label"; then
    log night-start ok "launchd job $label"
  else
    log night-start fail "launchctl start $label"
  fi
else
  nohup caffeinate -is node --env-file-if-exists="$ROOT/.env" "$ROOT/src/watchdog.ts" >"$pending/night.out" 2>&1 &
  log night-start ok "npm run night, detached"
fi

night=""
run_dir=""
watchdog_alive() {
  local pid
  pid=$(cat "$run_dir/watchdog.pid" 2>/dev/null) && kill -0 "$pid" 2>/dev/null
}
tries=0
while [ "$tries" -lt "$START_TRIES" ]; do
  if current=$(run src/tools/shotLog.ts running); then
    read -r night run_dir <<<"$current"
    watchdog_alive && break
  fi
  night=""
  tries=$((tries + 1))
  sleep "$POLL"
done
if [ -z "$night" ]; then
  log night fail "no night is running; see ~/moonrust-shots/.pending/$$/night.out"
  exit 1
fi
cat "$LOG" >>"$run_dir/nightshift.log"
LOG="$run_dir/nightshift.log"
log night ok "$night is running"

clips="$SHOTS_ROOT/$night/pack/clips"
mkdir -p "$clips"

# window <name> <command...>: a tmux window in front, so that the screen shows what is being filmed.
window() {
  local name=$1
  shift
  tmux new-window -d -t moonrust: -n "$name" "$@" >/dev/null 2>&1 && tmux select-window -t "moonrust:$name" >/dev/null 2>&1
}

# The night is over when it says so, or when no watchdog has been there for three looks.
dead=0
over() {
  [ -f "$run_dir/finished.json" ] && return 0
  if watchdog_alive; then dead=0; else dead=$((dead + 1)); fi
  [ "$dead" -ge 3 ]
}

plug_at=""
if [ "$plug" = 1 ]; then
  plug_log="$pending/plug.log"
  shown=0
  while :; do
    if over; then
      log plug fail "the night ended before the Porter was mid-port"
      break
    fi
    if run src/plug.ts --ready >/dev/null 2>&1; then
      : >"$plug_log"
      [ "$shown" = 1 ] || window plug tail -n +1 -f "$plug_log"
      shown=1
      plug_at=$(utc)
      rm -f "$clips/02-plug.mov"
      record "$clips/02-plug.mov" 120
      run src/plug.ts --auto >>"$plug_log" 2>&1
      status=$?
      if [ "$status" -eq 0 ]; then
        log plug ok "PASS"
        break
      fi
      # The Porter finished between the two looks: wait for the next one.
      if ! grep -q "^plug refused" "$plug_log"; then
        log plug fail "exit $status; see runs/$night/plug"
        break
      fi
    fi
    sleep "$POLL"
  done
  tmux select-window -t moonrust:1 >/dev/null 2>&1
fi

dead=0
deadline=$(($(date +%s) + ${budget:-25200} + 3600))
until [ -f "$run_dir/MORNING_REPORT.md" ] && [ -f "$run_dir/finished.json" ]; do
  if over && [ ! -f "$run_dir/finished.json" ]; then
    log report fail "no watchdog is running and the night is not finished"
    break
  fi
  if [ "$(date +%s)" -ge "$deadline" ]; then
    log report fail "no MORNING_REPORT.md an hour after the budget"
    break
  fi
  sleep "$POLL"
done
[ ! -f "$run_dir/MORNING_REPORT.md" ] || log report ok "MORNING_REPORT.md is there"
# Two more screenshots.
sleep "$SHOT"
sleep "$SHOT"

proof_log="$pending/proof.txt"
run src/proof.ts "$night" >"$proof_log" 2>&1
verdict=$(tail -n 1 "$proof_log")
case $verdict in
  "NIGHT "*) log proof ok "$verdict" ;;
  *) log proof fail "$verdict" ;;
esac
window proof /bin/bash -c "cat $(printf %q "$proof_log"); sleep 600"
proof_at=$(utc)
record "$clips/04-morning-proof.mov" 30

if out=$(/bin/bash "$ROOT/scripts/timelapse.sh" "$night" 2>&1); then
  log timelapse ok "$(echo "$out" | head -n 1)"
else
  log timelapse fail "$out"
fi

for pid in ${recordings[@]+"${recordings[@]}"}; do
  wait "$pid" 2>/dev/null
done
[ ! -s "$pending/01-night-start.mov" ] || mv "$pending/01-night-start.mov" "$clips/01-night-start.mov"

# clip <name> <start> <seconds>: logs a recording, and notes it in videos.jsonl when it is there.
clip() {
  if [ -s "$clips/$1.mov" ]; then
    printf '{"ts":"%s","clip":"%s","file":"~/moonrust-shots/%s/pack/clips/%s.mov","seconds":%d}\n' \
      "$2" "$1" "$night" "$1" "${MOONRUST_CLIP_SECONDS:-$3}" >>"$run_dir/videos.jsonl"
    log record ok "$1.mov"
  else
    log record fail "$1.mov was not recorded (is Screen Recording allowed for this terminal?)"
  fi
}
clip 01-night-start "$start_at" 120
[ -z "$plug_at" ] || clip 02-plug "$plug_at" 120
clip 04-morning-proof "$proof_at" 30

if out=$(run src/tools/pack.ts "$night" 2>&1); then
  log pack ok "$(echo "$out" | head -n 1)"
else
  log pack fail "$out"
fi
