// The shell scripts of the viewer, with fake screencapture, tmux, df and ffmpeg on PATH.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, symlinkSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { readJsonl } from "../src/state/files.ts";
import { put, script, tempDir } from "./helpers.ts";

const repo = join(import.meta.dirname, "..");
const scriptPath = (name: string): string => join(repo, "scripts", `${name}.sh`);
const NIGHT = "2026-12-19";

/** A PATH of only the named real tools, so that an installed tmux or ffmpeg is not found. */
function only(folder: string, tools: string[]): string {
  put(folder, "bin/.keep");
  for (const tool of tools) {
    const real = ["/bin", "/usr/bin"].map((dir) => join(dir, tool)).find((path) => existsSync(path));
    symlinkSync(real as string, join(folder, "bin", tool));
  }
  return join(folder, "bin");
}

it("the scripts pass bash -n", () => {
  for (const name of ["show", "shots", "timelapse", "nightshift"]) {
    const { status, stderr } = spawnSync("/bin/bash", ["-n", scriptPath(name)], { encoding: "utf8" });
    expect({ name, status, stderr }).toEqual({ name, status: 0, stderr: "" });
  }
});

describe("shots.sh", { timeout: 30_000 }, () => {
  function setup(options: { tmux: boolean; freeKB?: number }) {
    const root = tempDir();
    const home = join(root, "home");
    put(root, "moonrust.config.json", readFileSync(join(repo, "moonrust.config.json"), "utf8"));
    const nightDir = join(root, "runs", NIGHT);
    const startNight = () => put(nightDir, "night.json", JSON.stringify({ startedAt: new Date().toISOString() }));
    const bin = join(root, "bin");
    // The night ends during the first shot.
    script(
      bin,
      "screencapture",
      `for last; do :; done
printf jpg > "$last"
echo "$*" >> '${root}/captures'
printf '{"ts":"2026-12-19T23:00:00Z","reason":"completed"}' > '${nightDir}/finished.json'`,
    );
    script(bin, "caffeinate", `echo "$*" > '${root}/caffeinate'`);
    script(bin, "df", `printf 'Filesystem\\nx 1 1 ${options.freeKB ?? 99_000_000} 1%% /\\n'`);
    script(
      bin,
      "tmux",
      options.tmux
        ? `[ "$1" = capture-pane ] || exit 0
for last; do :; done
echo "$last $HOME/x AIzaSyA1234567890abcdefghijklmnop"`
        : "exit 1",
    );
    const env = {
      PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: home,
      MOONRUST_ROOT: root,
      MOONRUST_SHOT_SECONDS: "0.1",
    };
    return { root, home, nightDir, env, startNight };
  }

  const shotsOf = (nightDir: string) => readJsonl<{ file?: string; stop?: string }>(join(nightDir, "shots.jsonl"));

  it("stops 2 shots after the night ends, with the pane text kept", () => {
    const { root, home, nightDir, env, startNight } = setup({ tmux: true });
    startNight();
    const result = spawnSync("/bin/bash", [scriptPath("shots")], { env, encoding: "utf8", timeout: 20_000 });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("stopping: 2 shots after finished.json appeared");
    expect(readFileSync(join(root, "captures"), "utf8").trim().split("\n")).toHaveLength(3);
    expect(readFileSync(join(root, "captures"), "utf8")).toContain("-x -m -t jpg");
    expect(readFileSync(join(root, "caffeinate"), "utf8")).toMatch(/^-d -w \d+/);
    const lines = shotsOf(nightDir);
    expect(lines.filter((line) => line.file?.startsWith(`~/moonrust-shots/${NIGHT}/`))).toHaveLength(3);
    expect(lines.at(-1)?.stop).toBe("2 shots after finished.json appeared");
    expect(readdirSync(join(home, "moonrust-shots", NIGHT)).length).toBeGreaterThan(0);

    const panes = readJsonl<{ pane: string; file: string }>(join(nightDir, "panes.jsonl"));
    expect(panes.slice(0, 4).map((line) => line.pane)).toEqual(["omega", "tirion", "watchmen", "procs"]);
    expect(readFileSync(join(nightDir, panes[1]?.file ?? ""), "utf8")).toBe("moonrust:1.2 ~/x <redacted>\n");
    expect(readdirSync(join(nightDir, "_evidence", "panes")).length).toBeGreaterThanOrEqual(4);
  });

  it("goes on without a tmux session and says so once", () => {
    const { nightDir, env, startNight } = setup({ tmux: false });
    startNight();
    const result = spawnSync("/bin/bash", [scriptPath("shots")], { env, encoding: "utf8", timeout: 20_000 });
    expect(result.stdout.match(/no tmux session/g)).toHaveLength(1);
    expect(shotsOf(nightDir)).toHaveLength(4);
    expect(existsSync(join(nightDir, "panes.jsonl"))).toBe(false);
  });

  it("waits for a night, and stops when the disk is nearly full", async () => {
    const { nightDir, env, startNight } = setup({ tmux: false, freeKB: 1000 });
    const child = spawn("/bin/bash", [scriptPath("shots")], { env, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    const closed = new Promise((resolve) => child.on("close", resolve));
    await sleep(500);
    expect(out).toContain("waiting for a night");
    expect(out).not.toContain("stopping");
    startNight();
    expect(await closed).toBe(0);
    expect(shotsOf(nightDir)).toEqual([expect.objectContaining({ stop: "free disk under 2 GB" })]);
  });
});

describe("show.sh", () => {
  function setup(sessionExists: boolean) {
    const root = tempDir();
    const bin = join(root, "bin");
    script(
      bin,
      "tmux",
      `printf '%s\\n' "$*" >> '${root}/calls'
case "$1" in
  has-session) exit ${sessionExists ? 0 : 1} ;;
  new-session) echo '@7' ;;
  display-message) case "$*" in *window_index*) echo 0 ;; *) echo '%0' ;; esac ;;
  split-window) echo x >> '${root}/splits'; echo "%$(wc -l < '${root}/splits' | tr -d ' ')" ;;
esac`,
    );
    const env = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: root };
    const show = (...args: string[]) => spawnSync("/bin/bash", [scriptPath("show"), ...args], { env, encoding: "utf8" });
    const calls = () => readFileSync(join(root, "calls"), "utf8");
    return { show, calls };
  }

  it("numbers the panes 1.1 to 1.4 itself, in order, and hides the hostname", () => {
    const { show, calls } = setup(false);
    const result = show();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("tmux attach -t moonrust");
    const log = calls();
    expect(log).toContain("move-window -s @7 -t moonrust:1");
    expect(log).toContain("set-option -w -t @7 pane-base-index 1");
    expect(log).toContain("split-window -d -t %0 ");
    expect(log).toContain("split-window -d -t %1 ");
    expect(log).toContain("split-window -d -t %2 ");
    const panes = [...log.matchAll(/watch\.ts --pane (\w+)/g)].map((match) => match[1]);
    expect(panes).toEqual(["omega", "tirion", "watchmen", "procs"]);
    for (const [pane, label] of [["%0", "OMEGA spine"], ["%1", "TIRION porter"], ["%2", "WATCHMEN"], ["%3", "PROCESSES"]]) {
      expect(log).toContain(`set-option -p -t ${pane} @label ${label}`);
    }
    expect(log).toContain("PS1='moonrust$ '");
    expect(log).toContain("status-right  %H:%M");
    expect(log).toContain("new-window -d -t moonrust:2 -n watch");
    expect(log).toContain("new-window -d -t moonrust:3 -n shots");
    expect(log).toContain("scripts/shots.sh");
  });

  it("skips the screenshot window with --no-shots", () => {
    const { show, calls } = setup(false);
    expect(show("--no-shots").status).toBe(0);
    expect(calls()).not.toContain("shots.sh");
  });

  it("re-attaches to an existing session without changing it", () => {
    const { show, calls } = setup(true);
    expect(show().status).toBe(0);
    expect(calls().trim()).toBe("has-session -t =moonrust");
    expect(show("--bad").status).toBe(2);
  });

  it("without tmux, prints how to install it or split iTerm2", () => {
    const folder = tempDir();
    const env = { PATH: only(folder, ["dirname"]), HOME: folder };
    const result = spawnSync("/bin/bash", [scriptPath("show")], { env, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("brew install tmux");
    expect(result.stdout.match(/npm run watch -- --pane \w+/g)).toHaveLength(4);
  });
});

describe("nightshift.sh", { timeout: 40_000 }, () => {
  /** A fake `node` plays the night: the scripts are real, nothing of the repo's runs/ is touched. */
  function setup(options: { preflight?: number } = {}) {
    const root = tempDir();
    const bin = join(root, "bin");
    const home = join(root, "home");
    const runDir = join(root, "runs", NIGHT);
    put(home, ".keep");
    script(
      bin,
      "node",
      `shift
name=\${1##*/}; shift
echo "$name $* budget=$MOONRUST_NIGHT_BUDGET_SECONDS" >> '${root}/calls'
case $name in
  preflight.ts) echo "preflight says"; exit ${options.preflight ?? 0} ;;
  watchdog.ts)
    mkdir -p '${runDir}'; echo $$ > '${runDir}/watchdog.pid'; sleep 2
    echo report > '${runDir}/MORNING_REPORT.md'; echo '{}' > '${runDir}/finished.json' ;;
  shotLog.ts) [ -f '${runDir}/watchdog.pid' ] || exit 3; echo "${NIGHT} ${runDir}" ;;
  proof.ts) echo "NIGHT OK" ;;
  pack.ts) echo "pack: done" ;;
esac`,
    );
    script(bin, "caffeinate", `echo "caffeinate $1" >> '${root}/calls'\n[ "$2" = -w ] && exit 0\nshift; exec "$@"`);
    script(bin, "screencapture", `for last; do :; done\nprintf mov > "$last"`);
    script(bin, "launchctl", "exit 0");
    script(
      bin,
      "tmux",
      `echo "tmux $1" >> '${root}/calls'
case $1 in has-session) [ -f '${root}/session' ] ;; new-session) : > '${root}/session'; echo @1 ;; *) echo 1 ;; esac`,
    );
    const env = {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      MOONRUST_POLL_SECONDS: "0.2",
      MOONRUST_SHOT_SECONDS: "0.1",
      MOONRUST_CLIP_SECONDS: "1",
    };
    const run = (...args: string[]) =>
      spawnSync("/bin/bash", [scriptPath("nightshift"), ...args], { env, encoding: "utf8", timeout: 30_000 });
    const calls = () => readFileSync(join(root, "calls"), "utf8");
    return { run, calls, runDir, home };
  }

  it("runs the night under caffeinate, pulls the plug with --plug, then proves and packs it", () => {
    const { run, calls, runDir, home } = setup();
    const result = run("--plug", "--budget", "900");
    expect(result.status).toBe(0);
    const log = readFileSync(join(runDir, "nightshift.log"), "utf8");
    for (const step of ["preflight ok", "show ok", "night-start ok", "night ok", "plug ok", "report ok", "proof ok"]) {
      expect(log).toContain(step);
    }
    expect(log).toContain("pack ok: pack: done");
    const made = calls();
    expect(made).toContain("preflight.ts --no-open budget=900");
    expect(made).toContain("caffeinate -is");
    expect(made).toContain("plug.ts --ready");
    expect(made).toContain("plug.ts --auto");
    expect(made).toContain(`proof.ts ${NIGHT}`);
    expect(made).toContain(`pack.ts ${NIGHT}`);
    const videos = readJsonl<{ clip: string }>(join(runDir, "videos.jsonl")).map((line) => line.clip);
    expect(videos).toEqual(["01-night-start", "02-plug", "04-morning-proof"]);
    expect(readdirSync(join(home, "moonrust-shots", NIGHT, "pack", "clips"))).toHaveLength(3);
    // The time-lapse has no screenshots here: logged, and the rest went on.
    expect(log).toContain("timelapse fail");
  });

  it("does not touch the plug without --plug", () => {
    const { run, calls } = setup();
    expect(run().status).toBe(0);
    expect(calls()).not.toContain("plug.ts");
  });

  it("starts nothing when preflight fails, and refuses bad arguments", () => {
    const { run, calls } = setup({ preflight: 1 });
    const result = run();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("preflight says");
    expect(calls()).not.toContain("watchdog.ts");
    expect(calls()).not.toContain("tmux");
    expect(run("--budget", "x").status).toBe(2);
  });
});

describe("timelapse.sh", () => {
  const TOOLS = ["ls", "grep", "sort", "tail", "cat"];

  function setup() {
    const home = tempDir();
    // Written in the order of their file times, across midnight.
    for (const [name, content, time] of [["235900", "first ", 1000], ["000100", "second", 2000]] as const) {
      const file = put(home, `moonrust-shots/${NIGHT}/${name}.jpg`, content);
      utimesSync(file, time, time);
    }
    put(home, "moonrust-shots/2026-12-18/120000.jpg", "old");
    const path = only(home, TOOLS);
    const run = (...args: string[]) =>
      spawnSync("/bin/bash", [scriptPath("timelapse"), ...args], { env: { PATH: path, HOME: home }, encoding: "utf8" });
    return { home, path, run };
  }

  it("feeds the newest night's frames to ffmpeg, oldest first", () => {
    const { home, path, run } = setup();
    script(path, "ffmpeg", `echo "$*" > '${home}/args'\ncat > '${home}/frames'`);
    const result = run();
    expect(result.status).toBe(0);
    expect(readFileSync(join(home, "frames"), "utf8")).toBe("first second");
    const args = readFileSync(join(home, "args"), "utf8");
    expect(args).toContain("-framerate 30");
    expect(args).toContain("scale=1920:-2");
    expect(args).toContain(`moonrust-shots/${NIGHT}/timelapse.mp4`);
  });

  it("prints the iMovie hint without ffmpeg", () => {
    const { run } = setup();
    const result = run("2026-12-18");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("iMovie");
    expect(result.stdout).toContain("1 images");
  });

  it("says when there are no screenshots, and refuses a bad night id", () => {
    const { run } = setup();
    expect(run("2026-01-01").stderr).toContain("MISSING");
    expect(run("../x").status).toBe(1);
  });
});
