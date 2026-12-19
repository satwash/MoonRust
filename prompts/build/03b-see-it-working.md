# Build 3b: see it working, and proof of the night

For Tirion: read `docs/ARCHITECTURE.md` and the existing code first. Items 1-11 are yours. Item 12 is documentation that Claude writes.

Some things below belong to build 04 and do not exist yet: the launchd job, the heartbeat hash chain, `power.log`, and sending the report anywhere. Do not build or invent them here. Read them if present, and otherwise print MISSING (or "build 04") as the text says. The night budget is 7 h: set `watchdog.nightBudgetSeconds` to 25200.

The owner's specification, as written:

Build 03b: see it working + proof of the night. Do it after build 03, before build 04.
Tirion writes all code and tests; you write README/docs and run the checks. No new npm dependencies. Logs: home shown as ~, keys redacted. Every number comes from a log; if a file is missing, print MISSING and never guess. Viewers never write, kill or call a model.

1. Tirion's live log: tee the Porter's stderr, live, to runs/<night>/<unit>/porter-a<n>.log. Prefix each line with HH:MM:SS. Add a header line per try: time, model, session id, new or resumed. Git-ignore these logs. The record step copies the first 100 and last 100 lines of each log into the night's evidence folder.

2. Omega's live log: append every runner event the code gets from @future-agi/omega-core 1.5.0 to runs/<night>/<unit>/omega-events.jsonl: step started, finished or skipped on resume; checkpoint saved; run resumed from a checkpoint. Take event names from the package's .d.ts files; don't guess.

3. Heartbeat (whatever writes heartbeat.jsonl): add these fields:
   - hidIdleSeconds: seconds since the last keyboard/mouse input. From ioreg -c IOHIDSystem, HIDIdleTime / 1e9.
   - power: "AC" or "battery", from pmset -g batt.
   - diskFreeGB.

4. One viewer in src/show/.
   `npm run watch` shows all four sections on one screen, refreshed every 2 s, with ANSI colours. `--pane omega|tirion|watchmen|procs` shows one section full height. `--once` prints one frame (the tests use it).
   - Header: night id, start time, elapsed / 7 h budget, remaining, report reserve, STOP file yes/no, restarts.
   - omega: one row per unit (step, attempt, try, model, status), then the latest omega events. After a resume, show "resumed at <step>, skipped <n> done steps".
   - tirion: follows the newest porter log live. When a new attempt starts, it prints a separator line and switches to the new file.
   - watchmen: heartbeats (time, gap, power, idle; red if the last one is older than 10 min), hook allow/refuse lines (refusals in red), watchmen notes.
   - procs: the watchdog -> shift -> tirion (-> claude) tree from ps, with pid, pgid and elapsed time; screenshot count and age of the last shot.
   It follows the newest night by itself and shows "waiting for a night" when none is running.

5. `npm run show`: scripts/show.sh opens tmux session "moonrust", or re-attaches if it exists.
   - Window 1: a 2x2 grid of the four --pane views, with pane titles on top: OMEGA spine | TIRION porter | WATCHMEN | PROCESSES.
   - Window 2: `npm run watch`.
   - Window 3: the screenshot loop. Skip it with --no-shots.
   - Set PS1='moonrust$ ' so the hostname never shows on screen.
   - If tmux is missing, print `brew install tmux` and the four commands for iTerm2 split panes. Don't install anything.

6. `npm run shots`: scripts/shots.sh. It waits for a night to start, then runs `screencapture -x -m -t jpg` every 60 s.
   - Images go to ~/moonrust-shots/<night>/HHMMSS.jpg: outside the repo, never committed (the screen can show anything).
   - It keeps the display awake while running: caffeinate -d -w $$.
   - It appends {ts, file (with ~), bytes} to runs/<night>/shots.jsonl.
   - It stops 2 shots after MORNING_REPORT.md appears, or when free disk drops under 2 GB, and logs which one happened.
   `npm run timelapse [night]`: if ffmpeg is present, build ~/moonrust-shots/<night>/timelapse.mp4 at 30 fps, 1920 px wide. If not, print the iMovie hint.

   Pane text too (owner, added 2026-12-19), in the same loop, every 60 s:
   - save each of the 4 tmux panes as text with `tmux capture-pane -p -t moonrust:1.<n>` to runs/<night>/panes/<HHMMSS>-<omega|tirion|watchmen|procs>.txt (home shown as ~, keys redacted);
   - log {ts, pane, lines} to runs/<night>/panes.jsonl;
   - at night end, copy panes.jsonl plus one snapshot per pane per hour (not all of them) into the night's committable evidence folder. The script runs no git command.
   With no tmux session, skip the pane text, say so once, and keep taking screenshots.

7. `npm run plug`: the live pull-the-plug demo. Writes runs/<night>/plug/<HHMMSS>.json.
   a. Refuse unless the Porter is mid-port: porter pid alive and at least 3 tool lines in this attempt.
   b. Record: ledger line count and last key, porter session id, port.rs sha256 and line count, all pids, whether launchd is loaded.
   c. Print a big "PULLING THE PLUG hh:mm:ss" banner. kill -9 the watchdog, the shift process group and the porter process group.
      - Use pid files only; add a watchdog pid file if there isn't one.
      - Before killing, check the process cmdline contains the repo path.
      - Never use a broad pkill. Never touch the viewer, shots or tmux.
   d. Show "0 MoonRust processes left".
   e. If launchd is loaded, wait without touching anything and time how long until a new watchdog appears. Otherwise wait for Enter, then start the night the way the README says.
   f. Wait up to 15 min for the next ledger line, then check:
      - at least 2 shift-start lines;
      - no duplicate (unit, step, attempt, try);
      - Omega resumed at the interrupted step;
      - the Porter resumed the same session id;
      - port.rs was not reset (sha at the kill equals sha when the resumed Porter starts).
   g. Print PASS/FAIL with reasons. Append {variant:"live-demo", ...} to runs/kill-test.jsonl.
   Extra modes:
   - `--mark` / `--check`: for a real power-button test (mark, power off, boot, log in, check).
   - `--at HH:MM`: chaos timer. Only allowed when launchd is loaded. It detaches outside the night's process tree, sleeps under caffeinate, and pulls the plug at that time with no human. Its result goes in the morning report.

8. `npm run proof [night]`: src/proof.ts, read-only. One box, one ✓/✗ line per check:
   - ran from -> to (duration);
   - heartbeats: count vs expected; hash chain ok (or "build 04");
   - largest gap; every gap over 10 min must be explained by a restart in the ledger;
   - "no keyboard/mouse input since <time>" (last heartbeat time - its hidIdleSeconds);
   - on AC all night; no Sleep lines in power.log;
   - restarts: count, each automatic, seconds to come back;
   - ledger: no duplicate keys; per unit: verdict, tests passed/expected, gate, speed-up;
   - Sonar gate: from the night's log, else the SonarCloud project_status API;
   - report sent: where, when, HTTP status;
   - screenshots: count, first, last.
   Last line: NIGHT OK / INCOMPLETE / FAILED. `--md` prints the same as markdown.
   The morning report embeds the --md block. The sent message starts with a one-line headline, for example:
   "🌙 MoonRust night <id>: 7h02m unattended · no input since 22:58 · ⚡ plug 03:00 -> back in 11 s, nothing redone · ms PASSED 1193/1193 · gate OK · 2.4x faster"
   (this is only an example; real values come from the logs).

9. `npm run preflight`: read-only ✓/✗ checks; it changes nothing.
   - on AC power;
   - display sleep and screen saver settings;
   - disk free >= 10 GB;
   - tmux, ffmpeg and jq present;
   - launchd job loaded;
   - no STOP file;
   - GEMINI key set (never print it);
   - take a test screenshot and open it, so I can check windows show and not just wallpaper.

10. Tests: use fixture runs/ folders to cover:
    - a good night;
    - a gap with a restart, and a gap without one;
    - keyboard input at 03:00;
    - missing files -> INCOMPLETE;
    - plug verdicts;
    - tee redaction;
    - viewer --once frames.
    Run `bash -n` on the scripts, plus shellcheck if it's installed. Keep the Sonar gate green (new-code coverage >= 80%, 0 new issues).

11. Run it end to end once with the stand-in Porter (no model calls): show + a short night + plug -> PASS, then proof on that night. Paste the outputs into docs/tirion-log.md.

12. You write (docs):
    - README "See it working" section:
      - the show / watch / shots / plug / proof / timelapse commands;
      - plug demo recording steps: Cmd+Shift+5, npm run show, npm run plug, PASS on screen;
      - the rule: do the plug demo on a test night. Leave the real 7 h night untouched, or use `--at`.
    - Night checklist:
      - charger in, lid open;
      - Lock Screen settings: display off "Never", screen saver "Never";
      - Focus on and private apps closed (shots capture the whole screen);
      - Screen Recording allowed for the terminal app;
      - preflight all ✓;
      - start `npm run show`, then `npm run night` (or launchd);
      - then don't touch the Mac.
    - docs/video-shots.md: a 3-minute shot list: night start in show, plug demo, time-lapse, morning proof + phone notification, Sonar gate, a short interactive tirion clip.

Commit and push following the CLAUDE.md rules (chat-log export included).

## 13. One command for the whole night, and an evidence pack (owner, added 2026-12-19)

`npm run nightshift` (`scripts/nightshift.sh`), run once before bed:

1. `npm run preflight`. If any ✗, stop and say why (don't start a broken night).
2. Open `npm run show` (tmux) with shots on; record "night-start" for 2 minutes.
3. Start the night via launchd if loaded, else `npm run night` (detached, `nohup`).
4. No plug by default: the real night stays untouched. With `--plug`, pull it automatically at the first moment the Porter is mid-port (no clock time), film it, and start the night again from this script. It must pass with nobody there. (Owner, 2026-12-19: the plug is done at the porting stage only; this replaces the 03:00 timer, `--plug-at` and `--no-plug`, and item 7's `--at`.)
5. When `MORNING_REPORT.md` appears: wait 2 shots, run `npm run proof` (filmed), then `npm run timelapse`.
6. Build the evidence pack in `~/moonrust-shots/<night>/pack/`:
   - `clips/01-night-start.mov`, `02-plug.mov` (from this run, or the latest test run that has one), `03-timelapse.mp4`, `04-morning-proof.mov`
   - `rough-cut.mp4`: if ffmpeg exists, join the 4 clips in order (scaled to 1920 wide, same fps), with a 2 s title card before each ("22:58, night starts", "03:00 plug pulled", "7 h in 15 s", "06:01 proof"; times and durations from the logs, not these examples). If no ffmpeg, skip and say so.
   - `INDEX.md`: each clip with start time, length, what it shows, and the matching log lines (ledger, plug JSON, proof verdict). Every number comes from a log.
   - Copy (not move) the committable proofs into the night's evidence folder in the repo: ledger, heartbeat, `shots.jsonl`, `videos.jsonl`, plug JSON, kill-test line, `proof.md`, `power.log`. Images and videos are never committed.
7. Its own log: `runs/<night>/nightshift.log` (each step, time, ok/fail). If any step fails, log it and continue with the rest; the night itself must never depend on the camera.

Test with the stand-in Porter and a 15-minute budget (`--budget 900 --plug`): pack built, plug PASS, rough cut plays. Paste the outputs into `docs/tirion-log.md`. The stand-in must still be mid-port when the plug fires.
