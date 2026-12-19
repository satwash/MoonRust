// The steps of a unit other than `port-n`. No model calls here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evidenceDir } from "../state/night.ts";
import { cargoFetch } from "../tools/cargo.ts";
import { buildEvidence, diffEvidence, diffSummary, gateEvidence, gateSummary } from "../tools/evidence.ts";
import { checkBuildConfig, type Snapshot } from "../tools/guard.ts";
import { copyPorterLogs } from "../tools/porterLog.ts";
import { runRustAnything, type RustAnythingResult } from "../tools/rustAnything.ts";
import {
  baselinePath,
  note,
  porterCargoHome,
  unitLines,
  unitState,
  verifyCargoHome,
  verifyEnv,
  VERIFY_HOME,
  type UnitContext,
} from "./context.ts";

export function startStep(context: UnitContext): void {
  const { crate, unit } = context;
  note(context, { step: "start", status: "done", data: { crate, expectedCases: unit.expectedCases } });
}

/** Fills the Porter's cargo home, which has no network later, and verify's own. */
export async function fetchStep(context: UnitContext): Promise<void> {
  if (unitState(context).status !== "open") return;
  const { cargo, crateDir, root } = context;
  const env = verifyEnv(context);
  delete env["CARGO_TARGET_DIR"];
  for (const cargoHome of [porterCargoHome(context), verifyCargoHome(context)]) {
    await cargoFetch({ cargo, crateDir, cargoHome, cwd: join(root, VERIFY_HOME), env });
  }
  note(context, { step: "fetch", status: "done" });
}

function rustAnything(context: UnitContext, command: string): Promise<RustAnythingResult> {
  return runRustAnything({
    bin: context.rustAnything,
    command,
    crateDir: context.unit.crate,
    cwd: context.repoDir,
    policy: context.config.rustAnything,
    env: verifyEnv(context),
  });
}

interface Verdict {
  passed: boolean;
  reason: string;
  /** For the next attempt. */
  evidence?: string;
}

function isCleanDiff({ exitCode, report }: RustAnythingResult, expected: number): boolean {
  const diff = (report ?? {}) as { total?: number; passed?: number; failed?: number; missing?: unknown[] };
  const all = diff.total === expected && diff.passed === expected;
  return exitCode === 0 && all && diff.failed === 0 && (diff.missing?.length ?? 0) === 0;
}

/** Build, then diff, then the gate only when the diff is clean. */
async function verify(context: UnitContext): Promise<Verdict> {
  const build = await rustAnything(context, "build");
  if (build.exitCode !== 0) {
    return { passed: false, reason: "build failed", evidence: buildEvidence(`${build.stdout}${build.stderr}`) };
  }
  const diff = await rustAnything(context, "diff");
  const expected = context.unit.expectedCases;
  if (!isCleanDiff(diff, expected)) {
    if (diff.report === undefined) {
      return { passed: false, reason: "diff gave no report", evidence: `rust-anything diff: ${diff.stderr.slice(-4000)}` };
    }
    const reason = `${diffSummary(diff.report)}, ${expected} expected`;
    return { passed: false, reason, evidence: diffEvidence(diff.report) };
  }
  const gate = await rustAnything(context, "gate");
  const passed = gate.exitCode === 0 && (gate.report as { passed?: boolean } | undefined)?.passed === true;
  if (passed) return { passed, reason: `diff ${expected}/${expected} and gate passed` };
  return { passed, reason: gateSummary(gate.report), evidence: gateEvidence(gate.report) };
}

/** The build-config check comes first: nothing is built while it fails. */
export async function verifyStep(context: UnitContext, attempt: number): Promise<void> {
  const step = `verify-${attempt}`;
  const lines = unitLines(context);
  if (lines.some((entry) => entry.step === step) || unitState(context).status !== "open") return;
  if (!lines.some((entry) => entry.step === `port-${attempt}` && entry.status === "done")) return;
  const snapshot = JSON.parse(readFileSync(baselinePath(context, attempt), "utf8")) as Snapshot;
  const { targetsDir, crateDir } = context;
  const problems = checkBuildConfig({ targetsDir, crateDir, cargoHome: porterCargoHome(context), snapshot });
  if (problems.length > 0) {
    const reason = `build configuration: ${problems.map(({ path, reason: why }) => `${path} ${why}`).join("; ")}`;
    note(context, { step, attempt, status: "parked", data: { reason } });
    return;
  }
  const { passed, reason, evidence } = await verify(context);
  const last = attempt >= context.config.porter.maxAttempts;
  const failed = last ? "parked" : "failed";
  const why = !passed && last ? `${attempt} attempts without passing; last: ${reason}` : reason;
  note(context, { step, attempt, status: passed ? "passed" : failed, data: { reason: why, evidence } });
}

/** Only for a unit that passed. */
export async function benchStep(context: UnitContext): Promise<void> {
  if (unitState(context).status !== "passed") return;
  if (unitLines(context).some((entry) => entry.step === "bench")) return;
  const { exitCode, report, stderr } = await rustAnything(context, "bench");
  const data = { exitCode, report, stderr: exitCode === 0 ? undefined : stderr.slice(-2000) };
  note(context, { step: "bench", status: exitCode === 0 ? "done" : "failed", data });
}

export function recordStep(context: UnitContext): void {
  copyPorterLogs(context.unitDir, evidenceDir(context.runsDir, context.night), context.unit.id);
  const { status, reason } = unitState(context);
  const attempts = unitLines(context).filter((entry) => entry.step.startsWith("verify-")).length;
  const verdicts = { open: "PARKED", passed: "PASSED", parked: "PARKED", blocked: "BLOCKED (provider)" };
  const data = { verdict: verdicts[status], reason: reason ?? "no attempt passed", attempts };
  note(context, { step: "record", status: status === "open" ? "parked" : status, data });
}
