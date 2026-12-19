// Loads and validates moonrust.config.json. A bad config fails here, not in the middle of a night.
import { readFileSync } from "node:fs";
import { isAbsolute, normalize, sep } from "node:path";

export interface Unit {
  id: string;
  repo: string;
  crate: string;
  expectedCases: number;
}

export interface PorterConfig {
  maxAttempts: number;
  timeoutSeconds: number;
  /** A Tirion that has called no tool by then is stopped: the model never answered. */
  firstReplySeconds: number;
  maxModelRequests: number;
  env: string[];
  homeDir: string;
  settings: string;
  model: string;
  fallbackModel: string;
  providerBackoffSeconds: number[];
}

export interface WatchdogConfig {
  heartbeatSeconds: number;
  stuckStepSeconds: number;
  nightBudgetSeconds: number;
  stopFile: string;
}

export interface WatchmenConfig {
  model: string;
  maxModelCallsPerNight: number;
}

/** The work after the first pass: see "Filling the night" in docs/ARCHITECTURE.md. */
export interface FillConfig {
  casesPerRound: number;
  batchSeconds: number;
  providerRetrySeconds: number;
  reportReserveSeconds: number;
}

export interface RustAnythingPolicy {
  allowedCommands: string[];
  forbiddenFlags: string[];
}

export interface Config {
  targetsDir: string;
  runsDir: string;
  units: Unit[];
  porter: PorterConfig;
  watchdog: WatchdogConfig;
  watchmen: WatchmenConfig;
  fill: FillConfig;
  rustAnything: RustAnythingPolicy;
}

class Fields {
  readonly values: Record<string, unknown>;
  readonly name: string;

  constructor(value: unknown, name: string) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`config: ${name} must be an object`);
    }
    this.values = value as Record<string, unknown>;
    this.name = name;
  }

  fail(key: string, wanted: string): never {
    throw new Error(`config: ${this.name}.${key} must be ${wanted}`);
  }

  child(key: string): Fields {
    return new Fields(this.values[key], `${this.name}.${key}`);
  }

  text(key: string): string {
    const value = this.values[key];
    return isText(value) ? value : this.fail(key, "a non-empty string");
  }

  /** A relative path that stays inside the folder it is relative to. */
  inside(key: string): string {
    const value = normalize(this.text(key));
    const escapes = isAbsolute(value) || value === ".." || value.startsWith(`..${sep}`);
    return escapes ? this.fail(key, "a relative path without '..'") : value;
  }

  positive(key: string): number {
    const value = this.values[key];
    return typeof value === "number" && value > 0 ? value : this.fail(key, "a positive number");
  }

  integer(key: string): number {
    const value = this.positive(key);
    return Number.isInteger(value) ? value : this.fail(key, "a whole number");
  }

  list(key: string): unknown[] {
    const value = this.values[key];
    return Array.isArray(value) && value.length > 0 ? value : this.fail(key, "a non-empty list");
  }

  texts(key: string): string[] {
    const value = this.list(key);
    return value.every(isText) ? value : this.fail(key, "a list of strings");
  }

  delays(key: string): number[] {
    const value = this.list(key);
    const isDelay = (item: unknown): item is number => typeof item === "number" && item >= 0;
    return value.every(isDelay) ? value : this.fail(key, "a list of numbers, none negative");
  }
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function parseUnit(value: unknown, index: number): Unit {
  const unit = new Fields(value, `units[${index}]`);
  const id = unit.text("id");
  // The id names folders under runs/ and is part of session ids. A leading "_" is the spine's own.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) unit.fail("id", "letters, digits, '.', '_' or '-'");
  return { id, repo: unit.inside("repo"), crate: unit.inside("crate"), expectedCases: unit.integer("expectedCases") };
}

function parseUnits(root: Fields): Unit[] {
  const units = root.list("units").map((unit, index) => parseUnit(unit, index));
  if (new Set(units.map((unit) => unit.id)).size !== units.length) root.fail("units", "a list with unique ids");
  return units;
}

function parsePorter(porter: Fields): PorterConfig {
  return {
    maxAttempts: porter.integer("maxAttempts"),
    timeoutSeconds: porter.positive("timeoutSeconds"),
    firstReplySeconds: porter.positive("firstReplySeconds"),
    maxModelRequests: porter.integer("maxModelRequests"),
    env: porter.texts("env"),
    homeDir: porter.inside("homeDir"),
    settings: porter.inside("settings"),
    model: porter.text("model"),
    fallbackModel: porter.text("fallbackModel"),
    providerBackoffSeconds: porter.delays("providerBackoffSeconds"),
  };
}

function parseWatchdog(watchdog: Fields): WatchdogConfig {
  return {
    heartbeatSeconds: watchdog.positive("heartbeatSeconds"),
    stuckStepSeconds: watchdog.positive("stuckStepSeconds"),
    nightBudgetSeconds: watchdog.positive("nightBudgetSeconds"),
    stopFile: watchdog.inside("stopFile"),
  };
}

function parseFill(fill: Fields): FillConfig {
  return {
    casesPerRound: fill.integer("casesPerRound"),
    batchSeconds: fill.positive("batchSeconds"),
    providerRetrySeconds: fill.positive("providerRetrySeconds"),
    reportReserveSeconds: fill.positive("reportReserveSeconds"),
  };
}

export function parseConfig(value: unknown): Config {
  const root = new Fields(value, "root");
  const watchmen = root.child("watchmen");
  const policy = root.child("rustAnything");
  return {
    targetsDir: root.text("targetsDir"),
    runsDir: root.inside("runsDir"),
    units: parseUnits(root),
    porter: parsePorter(root.child("porter")),
    watchdog: parseWatchdog(root.child("watchdog")),
    watchmen: { model: watchmen.text("model"), maxModelCallsPerNight: watchmen.integer("maxModelCallsPerNight") },
    fill: parseFill(root.child("fill")),
    rustAnything: {
      allowedCommands: policy.texts("allowedCommands"),
      forbiddenFlags: policy.texts("forbiddenFlags"),
    },
  };
}

/** `MOONRUST_NIGHT_BUDGET_SECONDS` shortens a test night (`npm run nightshift -- --budget`). */
export function loadConfig(path: string, env: NodeJS.ProcessEnv = process.env): Config {
  const config = parseConfig(JSON.parse(readFileSync(path, "utf8")));
  const budget = env["MOONRUST_NIGHT_BUDGET_SECONDS"];
  if (budget) {
    if (!/^[1-9]\d*$/.test(budget)) throw new Error("config: MOONRUST_NIGHT_BUDGET_SECONDS is not a number of seconds");
    config.watchdog.nightBudgetSeconds = Number(budget);
  }
  return config;
}
