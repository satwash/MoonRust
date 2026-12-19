// What every step of one unit needs: its paths, its ledger lines and its state.
import { join, resolve } from "node:path";
import type { ModelProvider } from "@future-agi/omega-core";
import type { Config, Unit } from "../config.ts";
import { appendLedger, readLedger, type LedgerEntry } from "../state/ledger.ts";
import type { GuardTarget } from "../tools/guard.ts";

/** Verify's own cargo home and build folder, which the Porter cannot write. */
export const VERIFY_HOME = ".verify-home";
/** Secrets that code built from the port must not see. */
const SECRETS = ["GEMINI_API_KEY", "SONAR_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

export interface ShiftContext {
  root: string;
  config: Config;
  night: string;
  env: NodeJS.ProcessEnv;
  /** Absolute paths of the real binaries. */
  rustAnything: string;
  cargo: string;
  porterProgram: string[];
  /** The watchmen's model; absent with no key. */
  live?: ModelProvider | undefined;
}

export interface UnitContext extends ShiftContext {
  unit: Unit;
  runsDir: string;
  unitDir: string;
  targetsDir: string;
  repoDir: string;
  crateDir: string;
  /** The crate relative to the targets repo. */
  crate: string;
}

export function unitContext(shift: ShiftContext, unit: Unit): UnitContext {
  const runsDir = join(shift.root, shift.config.runsDir);
  const targetsDir = resolve(shift.root, shift.config.targetsDir);
  const repoDir = join(targetsDir, unit.repo);
  return {
    ...shift,
    unit,
    runsDir,
    unitDir: join(runsDir, shift.night, unit.id),
    targetsDir,
    repoDir,
    crateDir: join(repoDir, unit.crate),
    crate: join(unit.repo, unit.crate),
  };
}

export function unitLines(context: UnitContext): LedgerEntry[] {
  return readLedger(context.runsDir, context.night).filter((entry) => entry.unit === context.unit.id);
}

export interface Note {
  step: string;
  attempt?: number;
  try?: number;
  status: string;
  data?: unknown;
}

export function note(context: UnitContext, { step, attempt = 1, status, data = {}, ...rest }: Note): void {
  const key = context.env["GEMINI_API_KEY"];
  const safe: unknown = key ? JSON.parse(JSON.stringify(data).replaceAll(key, "<redacted>")) : data;
  const { night, unit } = context;
  appendLedger(context.runsDir, { night, unit: unit.id, step, attempt, try: rest.try ?? 1, status, data: safe });
}

export interface UnitState {
  status: "open" | "passed" | "parked" | "blocked";
  reason?: string;
}

/** Read from the ledger, so a step run again after a kill sees what really happened. */
export function unitState(context: UnitContext): UnitState {
  for (const { status, data } of unitLines(context)) {
    if (status === "passed" || status === "parked" || status === "blocked") {
      return { status, reason: (data as { reason?: string }).reason };
    }
  }
  return { status: "open" };
}

export function verifyCargoHome(context: UnitContext): string {
  return join(context.root, VERIFY_HOME, "cargo");
}

/** The environment of the spine's cargo and rust-anything calls. */
export function verifyEnv(context: UnitContext): NodeJS.ProcessEnv {
  const kept = Object.entries(context.env).filter(([name]) => !SECRETS.includes(name) && !name.startsWith("OMEGA_"));
  return {
    ...Object.fromEntries(kept),
    CARGO_HOME: verifyCargoHome(context),
    CARGO_TARGET_DIR: join(context.root, VERIFY_HOME, "target", context.unit.id),
  };
}

export function porterCargoHome(context: UnitContext): string {
  return context.env["CARGO_HOME"] ?? join(context.env["HOME"] ?? "", ".cargo");
}

export function guardTarget(context: UnitContext): GuardTarget {
  const repos = context.config.units.map((unit) => unit.repo);
  return { targetsDir: context.targetsDir, crate: context.crate, repos };
}

export function baselinePath(context: UnitContext, attempt: number): string {
  return join(context.unitDir, `baseline-${attempt}.json`);
}
