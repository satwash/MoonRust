// The shift: one night's run over the units in the config. Started by the watchdog as
// `node src/shift.ts --night <id>`. Exit 0 means done (or STOP); anything else is a crash.
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ModelProvider } from "@future-agi/omega-core";
import { liveWatchman } from "./agents/watchman.ts";
import { loadConfig, type Config } from "./config.ts";
import { writeMorningReport } from "./report/morning.ts";
import { secretValues } from "./state/files.ts";
import { porterProgram } from "./tools/porter.ts";
import { smokeCheck } from "./tools/smoke.ts";
import { note, unitContext, unitLines, type ShiftContext, type UnitContext } from "./workflow/context.ts";
import { runFill } from "./workflow/fill.ts";
import { runReport } from "./workflow/report.ts";
import { runUnit } from "./workflow/unit.ts";

export interface ShiftOptions {
  root: string;
  night: string;
  config: Config;
  env?: NodeJS.ProcessEnv;
  smokeBaseUrl?: string;
  /** The watchmen's model, in place of the live one that GEMINI_API_KEY gives. */
  watchman?: ModelProvider;
  watchmanBaseUrl?: string;
}

/** The first executable of that name in PATH's absolute folders. */
export function findProgram(name: string, path: string | undefined): string {
  for (const folder of (path ?? "").split(":").filter((entry) => isAbsolute(entry))) {
    const candidate = join(folder, name);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not here.
    }
  }
  throw new Error(`shift: ${name} is not on PATH (source ../.toolchain/env.sh first)`);
}

/** Runs one unit. False when it could not be carried through: a later run resumes it. */
async function runOne(context: UnitContext, stopRequested: () => boolean): Promise<boolean> {
  if (unitLines(context).some((entry) => entry.step === "record")) return true;
  try {
    const result = await runUnit(context, stopRequested);
    if (result.status !== "failed") return true;
    const step = result.steps.find((entry) => entry.status === "failed");
    reportError(context, `${step?.nodeId ?? "workflow"}: ${step?.error ?? result.statusReason ?? "failed"}`);
  } catch (error) {
    reportError(context, error instanceof Error ? error.message : String(error));
  }
  return false;
}

function reportError(context: UnitContext, message: string): void {
  console.error(`shift: unit ${context.unit.id}: ${message}`);
  const earlier = unitLines(context).filter((entry) => entry.step === "error").length;
  note(context, { step: "error", try: earlier + 1, status: "error", data: { reason: message.slice(0, 2000) } });
}

/**
 * The morning report. The Reporter is asked only when every unit has its verdict and STOP is not there;
 * otherwise the report is rendered from the ledger as it stands.
 */
async function report(shift: ShiftContext, stopped: boolean): Promise<boolean> {
  const { root, night, config, env, live } = shift;
  const runsDir = join(root, config.runsDir);
  const secrets = secretValues(env);
  const source = { runsDir, night, config, secrets };
  const done = config.units.every((unit) => unitLines(unitContext(shift, unit)).some((entry) => entry.step === "record"));
  try {
    const cap = config.watchmen.maxModelCallsPerNight;
    if (done && !stopped) await runReport(source, { runsDir, night, cap, live, secrets });
    else writeMorningReport(source);
    return true;
  } catch (error) {
    console.error(`shift: report: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

export async function runShift(options: ShiftOptions): Promise<number> {
  const { root, night, config, env = process.env, smokeBaseUrl, watchmanBaseUrl } = options;
  const stopRequested = (): boolean => existsSync(join(root, config.watchdog.stopFile));
  const shift: ShiftContext = {
    root,
    night,
    config,
    env,
    rustAnything: findProgram("rust-anything", env["PATH"]),
    cargo: findProgram("cargo", env["PATH"]),
    porterProgram: porterProgram(root, env),
    live: options.watchman ?? liveWatchman(config.watchmen.model, env, watchmanBaseUrl),
  };
  await smokeCheck({
    runsDir: join(root, config.runsDir),
    night,
    models: [config.porter.model, config.porter.fallbackModel],
    apiKey: env["GEMINI_API_KEY"],
    baseUrl: smokeBaseUrl,
  });
  let failed = false;
  for (const unit of config.units) {
    if (stopRequested()) break;
    // One unit that fails does not take the others' night with it.
    failed = !(await runOne(unitContext(shift, unit), stopRequested)) || failed;
  }
  const units = config.units.map((unit) => unitContext(shift, unit));
  failed = !(await runFill(units, stopRequested)) || failed;
  failed = !(await report(shift, stopRequested())) || failed;
  return failed ? 1 : 0;
}

if (import.meta.main) {
  const root = join(import.meta.dirname, "..");
  const night = process.argv[process.argv.indexOf("--night") + 1];
  if (!process.argv.includes("--night") || !night) throw new Error("usage: node src/shift.ts --night <id>");
  process.exitCode = await runShift({ root, night, config: loadConfig(join(root, "moonrust.config.json")) });
}
