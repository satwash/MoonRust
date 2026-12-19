#!/bin/bash
# `npm run show [-- --no-shots]`: the tmux session "moonrust", or re-attaches to it.
#   window 1: moonrust:1.1 omega, 1.2 tirion, 1.3 watchmen, 1.4 procs
#   window 2: `npm run watch`; window 3: the screenshot loop
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
SESSION=moonrust

shots=1
for arg in "$@"; do
  case $arg in
    --no-shots) shots=0 ;;
    *)
      echo "usage: npm run show -- [--no-shots]" >&2
      exit 2
      ;;
  esac
done

if ! command -v tmux >/dev/null 2>&1; then
  shown=$ROOT
  case $ROOT in "$HOME"/*) shown="~${ROOT#"$HOME"}" ;; esac
  echo "tmux is not installed. Install it with:"
  echo "  brew install tmux"
  echo "Or split an iTerm2 window into four panes (Cmd+D, Cmd+Shift+D) and run one command in each:"
  for pane in omega tirion watchmen procs; do
    echo "  cd $shown && npm run watch -- --pane $pane"
  done
  exit 1
fi

attach() {
  if [ -n "${TMUX:-}" ]; then
    exec tmux switch-client -t "=$SESSION"
  elif [ -t 0 ] && [ -t 1 ]; then
    exec tmux attach-session -t "=$SESSION"
  fi
  echo "show: session $SESSION is ready: tmux attach -t $SESSION"
}

if tmux has-session -t "=$SESSION" 2>/dev/null; then
  attach
  exit 0
fi

Q_ROOT=$(printf %q "$ROOT")
Q_NODE=$(printf %q "$(command -v node)")
Q_PATH=$(printf %q "$PATH")

# The command, then a shell whose prompt names no host. Ctrl-C stops the command, not the pane.
pane_command() {
  printf '%s' "trap : INT; cd $Q_ROOT && $1; export BASH_SILENCE_DEPRECATION_WARNING=1 PS1='moonrust\$ '; exec /bin/bash --norc --noprofile -i"
}
view() { pane_command "$Q_NODE --env-file-if-exists=.env src/show/watch.ts $1"; }

# The user's tmux settings may number windows and panes from anything: both are set here.
window=$(tmux new-session -d -s "$SESSION" -n panes -x 220 -y 55 -P -F '#{window_id}' /bin/bash -c "$(view '--pane omega')")
if [ "$(tmux display-message -p -t "$window" '#{window_index}')" != 1 ]; then
  tmux move-window -s "$window" -t "$SESSION:1"
fi
tmux set-option -w -t "$window" pane-base-index 1

# The default status line and pane titles show the hostname.
tmux set-option -t "$SESSION" status-left '[moonrust] '
tmux set-option -t "$SESSION" status-right ' %H:%M '
tmux set-option -t "$SESSION" set-titles off
tmux set-option -w -t "$window" automatic-rename off
tmux set-option -w -t "$window" pane-border-status top
tmux set-option -w -t "$window" pane-border-format ' #{@label} '

label() { tmux set-option -p -t "$1" @label "$2"; }
# Splits the given pane; the new one comes right after it in the numbering.
split() {
  tmux split-window -d -t "$1" -P -F '#{pane_id}' /bin/bash -c "$(view "--pane $2")"
  tmux select-layout -t "$window" tiled >/dev/null
}
first=$(tmux display-message -p -t "$window" '#{pane_id}')
second=$(split "$first" tirion)
third=$(split "$second" watchmen)
fourth=$(split "$third" procs)
label "$first" 'OMEGA spine'
label "$second" 'TIRION porter'
label "$third" 'WATCHMEN'
label "$fourth" 'PROCESSES'

tmux new-window -d -t "$SESSION:2" -n watch /bin/bash -c "$(view '')"
if [ "$shots" = 1 ]; then
  tmux new-window -d -t "$SESSION:3" -n shots /bin/bash -c "$(pane_command "PATH=$Q_PATH /bin/bash scripts/shots.sh")"
fi
tmux select-window -t "$SESSION:1"
attach
