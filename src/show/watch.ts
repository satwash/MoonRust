// The viewer: `npm run watch [-- --pane omega|tirion|watchmen|procs] [-- --once]`. It never writes,
// kills or calls a model. It follows the newest night by itself.
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { loadConfig, type Config } from "../config.ts";
import { secretValues } from "../state/files.ts";
import { latestNight } from "../state/night.ts";
import { header, omega, procs, tirion, watchmen, type View } from "./sections.ts";
import { fit, paint, type Line, type Section } from "./text.ts";

const SECTIONS = { omega, tirion, watchmen, procs };
export type Pane = keyof typeof SECTIONS;
const REFRESH_MS = 2000;

export interface FrameOptions {
  root: string;
  config: Config;
  pane?: Pane;
  width: number;
  height: number;
  now?: Date;
  ps?: string;
  secrets?: string[];
}

/** A section that cannot be read says so; the others are still shown. */
function safely(name: Pane, view: View): Section {
  try {
    return SECTIONS[name](view);
  } catch (error) {
    const text = `cannot read: ${error instanceof Error ? error.message : String(error)}`;
    return { title: name, head: [{ text, colour: "red" }], tail: [] };
  }
}

export function renderFrame({ root, config, pane, width, height, now = new Date(), ps, secrets = [] }: FrameOptions): string[] {
  const runsDir = join(root, config.runsDir);
  const night = latestNight(runsDir, config.watchdog.nightBudgetSeconds, now);
  const view: View = { root, config, runsDir, night, now, ps };
  const lines: Line[] = header(view);
  const names = pane ? [pane] : (Object.keys(SECTIONS) as Pane[]);
  const room = Math.max(0, height - lines.length);
  for (const [index, name] of names.entries()) {
    // The rows that do not divide evenly go to the first sections.
    const share = Math.floor(room / names.length) + (index < room % names.length ? 1 : 0);
    lines.push(...fit(safely(name, view), share));
  }
  return lines.slice(0, height).map((line) => paint(line, width, secrets));
}

export interface WatchOptions {
  root: string;
  write: (text: string) => void;
  size?: () => { width: number; height: number };
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  refreshMs?: number;
  ps?: string;
}

const terminalSize = (): { width: number; height: number } => ({
  width: process.stdout.columns ?? 120,
  height: process.stdout.rows ?? 48,
});

/** Undefined for arguments it does not know. */
function options(args: string[]): { once: boolean; pane?: Pane } | undefined {
  try {
    const { values } = parseArgs({ args, options: { once: { type: "boolean" }, pane: { type: "string" } } });
    const { once = false, pane } = values;
    if (pane !== undefined && !Object.hasOwn(SECTIONS, pane)) return undefined;
    return { once, pane: pane as Pane | undefined };
  } catch {
    return undefined;
  }
}

export async function watch(args: string[], settings: WatchOptions): Promise<number> {
  const { root, write, size = terminalSize, env = process.env, signal, refreshMs = REFRESH_MS, ps } = settings;
  const parsed = options(args);
  if (parsed === undefined) {
    console.error("usage: npm run watch -- [--once] [--pane omega|tirion|watchmen|procs]");
    return 2;
  }
  const config = loadConfig(join(root, "moonrust.config.json"));
  const secrets = secretValues(env);
  const frame = (): string[] => renderFrame({ root, config, pane: parsed.pane, ...size(), ps, secrets });
  if (parsed.once) {
    write(`${frame().join("\n")}\n`);
    return 0;
  }
  write("\x1b[2J");
  while (!signal?.aborted) {
    // Drawn over the old frame, clearing only what is left of each line, so it does not flicker.
    write(`\x1b[H${frame().join("\x1b[K\n")}\x1b[K\x1b[J`);
    await sleep(refreshMs, undefined, { signal }).catch(() => {});
  }
  return 0;
}

if (import.meta.main) {
  const controller = new AbortController();
  process.on("SIGINT", () => controller.abort());
  process.exitCode = await watch(process.argv.slice(2), {
    root: join(import.meta.dirname, "..", ".."),
    write: (text) => process.stdout.write(text),
    signal: controller.signal,
  });
}
