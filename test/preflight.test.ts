// `npm run preflight` with fake pmset, defaults, screencapture and open on PATH.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.ts";
import { runPreflight, type PreflightOptions } from "../src/preflight.ts";
import { put, script, tempDir } from "./helpers.ts";

const KEY = "AIzaSyA1234567890abcdefghijklmnop";

function mac(options: { display?: number; saver?: string; tools?: string[] } = {}) {
  const { display = 0, saver = "echo 0", tools = ["tmux", "jq", "ffmpeg"] } = options;
  const root = tempDir();
  const bin = join(root, "bin");
  script(bin, "pmset", `[ "$2" = batt ] && { echo "Now drawing from 'AC Power'"; exit 0; }\necho " displaysleep  ${display}"`);
  script(bin, "defaults", saver);
  script(bin, "screencapture", `for last; do :; done\nprintf jpg > "$last"`);
  script(bin, "open", `echo "$*" > '${root}/opened'`);
  for (const tool of tools) script(bin, tool, "exit 0");
  const printed: string[] = [];
  const run = (args: string[] = [], overrides: Partial<PreflightOptions> = {}): number =>
    runPreflight(args, {
      root,
      config: loadConfig(join(import.meta.dirname, "..", "moonrust.config.json")),
      env: { PATH: bin, GEMINI_API_KEY: KEY },
      print: (line) => printed.push(line),
      launchd: () => false,
      freeDisk: () => 50,
      shot: join(root, "shot.jpg"),
      ...overrides,
    });
  return { root, run, text: () => printed.join("\n") };
}

describe("preflight", () => {
  it("is ready, warns only about launchd, opens the screenshot and never prints the key", () => {
    const made = mac();
    expect(made.run()).toBe(0);
    expect(made.text()).toContain("✓ power: AC");
    expect(made.text()).toContain("! launchd job loaded");
    expect(made.text()).toContain("preflight: ready");
    expect(made.text()).not.toContain(KEY);
    expect(readFileSync(join(made.root, "opened"), "utf8")).toContain("shot.jpg");
  });

  it("is still ready without ffmpeg, and --no-open opens nothing", () => {
    const made = mac({ tools: ["tmux", "jq"] });
    expect(made.run(["--no-open"])).toBe(0);
    expect(made.text()).toContain("! ffmpeg is missing");
    expect(existsSync(join(made.root, "opened"))).toBe(false);
  });

  it.each([
    ["0", " displaysleep         0 (display sleep prevented by caffeinate)", "✓ display sleep: never"],
    ["10", "\tdisplaysleep\t10", "✗ display sleep: after 10 min (set Never)"],
  ])("reads displaysleep %s from a whole `pmset -g`", (_, line, expected) => {
    const made = mac();
    const settings = ["System-wide power settings:", "Currently in use:", " sleep                1 (sleep prevented by powerd)", line, " disksleep            10"];
    script(join(made.root, "bin"), "pmset", `[ "$2" = batt ] && exit 0\nprintf '%s\\n' ${settings.map((text) => `'${text}'`).join(" ")}`);
    made.run(["--no-open"]);
    expect(made.text()).toContain(expected);
  });

  it("is not ready, and says why", () => {
    const made = mac({ display: 10, saver: "exit 1", tools: [] });
    put(made.root, "STOP");
    expect(made.run([], { env: { PATH: join(made.root, "bin") }, freeDisk: () => 9 })).toBe(1);
    const text = made.text();
    expect(text).toContain("✗ display sleep: after 10 min (set Never)");
    expect(text).toContain("✗ screen saver: MISSING");
    expect(text).toContain("✗ disk free: 9 GB");
    expect(text).toContain("✗ tmux");
    expect(text).toContain("✗ jq");
    expect(text).toContain("✗ STOP file is there");
    expect(text).toContain("✗ GEMINI_API_KEY is set");
    expect(text).toContain("7 ✗, not ready");
  });
});
