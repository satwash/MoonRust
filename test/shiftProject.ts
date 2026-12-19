// A project like this one, with a small targets repo, a fake Porter, rust-anything and cargo.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ModelProvider } from "@future-agi/omega-core";
import { loadConfig, type Config } from "../src/config.ts";
import { readIfExists, readJsonl } from "../src/state/files.ts";
import { readLedger, type LedgerEntry } from "../src/state/ledger.ts";
import { runShift } from "../src/shift.ts";
import { put, script, tempDir } from "./helpers.ts";

export const NIGHT = "2026-12-19";
export const CRATE = "ts/ms/rust/index-rs";
export const PORT = `${CRATE}/src/port.rs`;
const realRoot = join(import.meta.dirname, "..");

export interface FakeCall {
  write?: Record<string, string>;
  shell?: string;
  hook?: unknown[];
  stderr?: string[];
  result?: Record<string, unknown> | null;
  exit?: number;
  hang?: boolean;
  delaySeconds?: number;
  killShift?: boolean;
}

export interface PorterLog {
  args: string[];
  task: string;
  env: Record<string, string>;
}

const fakeRustAnything = (log: string): string => `
echo "$PWD|$CARGO_HOME|$CARGO_TARGET_DIR|\${GEMINI_API_KEY-unset}|$*" >>'${log}'
case "$1" in
  refresh)
    if grep -q NOREFRESH "$2/src/port.rs"; then echo 'error: unsupported type in the signature of parse' >&2; exit 1; fi
    echo '// regenerated' >"$2/src/lib.rs" ;;
  build)
    if grep -q NOBUILD "$2/src/port.rs"; then echo 'error[E0308]: mismatched types' >&2; exit 101; fi ;;
  diff)
    total=$(($(wc -l <"$2/cases.jsonl")))
    # A port that says STILLWRONG fails once fuzz has added a case.
    if grep -q STILLWRONG "$2/src/port.rs" && [ "$total" -gt 2 ]; then
      echo '{"total":'"$total"',"passed":2,"failed":1,"missing":[],"groups":[{"id":"g-fresh"}]}'
      exit 1
    fi
    if grep -Eq 'PASS|GATEFAIL' "$2/src/port.rs"; then
      echo '{"total":'"$total"',"passed":'"$total"',"failed":0,"missing":[],"groups":[]}'
    else
      echo '{"total":2,"passed":0,"failed":2,"missing":[],"port":"hidden","groups":[{"id":"g-ms","cases":2}]}'
      exit 1
    fi ;;
  gate)
    if grep -q GATEFAIL "$2/src/port.rs"; then
      echo '{"passed":false,"checks":[{"name":"size","passed":false,"detail":"too big","fix":"shrink it"},{"name":"fmt","passed":true,"detail":"formatted"}]}'
      exit 1
    fi
    echo '{"passed":true,"checks":[]}' ;;
  bench) echo '[{"fn":"format","cases":2,"original_ns":20,"rust_ns":10,"speedup":2}]' ;;
  fuzz)
    # $5 is the seed. A port that says FUZZFAIL differs on a fresh input; KILLSHIFT kills the shift, once.
    if grep -q KILLSHIFT "$2/src/port.rs" && [ ! -e "$2/target/killed" ] && [ "$5" -ge 2 ]; then
      mkdir -p "$2/target"; touch "$2/target/killed"; echo '{"uncounted":1}' >>"$2/cases.jsonl"; kill -9 $PPID; exit 1
    fi
    if grep -q FUZZBROKEN "$2/src/port.rs"; then echo '{}' >>"$2/cases.jsonl"; echo 'error: no fresh cases were compared' >&2; exit 1; fi
    sleep 0.05
    if grep -q FUZZFAIL "$2/src/port.rs"; then
      echo '{"fuzzed":1}' >>"$2/cases.jsonl"
      echo '{"cases":3,"passed":2,"failed":1,"mismatches":[{"fn":"parse","args":["-0"]}]}'
      exit 1
    fi
    echo '{"cases":3,"passed":3,"failed":0,"mismatches":[]}' ;;
esac`;

export function shiftProject(calls: FakeCall[] = [{}]) {
  const root = tempDir();
  for (const file of ["prompts/porter.md", "config/porter-tirion-settings.toml"]) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    copyFileSync(join(realRoot, file), join(root, file));
  }
  const config: Config = loadConfig(join(realRoot, "moonrust.config.json"));
  config.targetsDir = "targets";
  config.units = [{ id: "ms", repo: "ts/ms", crate: "rust/index-rs", expectedCases: 2 }];
  config.porter.providerBackoffSeconds = [0, 0, 0];
  // No time to fill: a test of the fill lowers this.
  config.fill.reportReserveSeconds = config.watchdog.nightBudgetSeconds;

  const targets = join(root, "targets");
  put(targets, "ts/ms/src/index.ts", "export const ms = 1;\n");
  put(targets, `${CRATE}/Cargo.toml`, '[package]\nname = "x"\n\n[dependencies]\nserde = "1"\n');
  put(targets, PORT, "// stub\n");
  put(targets, `${CRATE}/recorded-from.json`, '{"file_sha256":{"src/index.ts":"0"}}');
  put(targets, `${CRATE}/cases.jsonl`, "{}\n{}\n");

  const rustAnythingLog = join(root, "rust-anything.log");
  const cargoLog = join(root, "cargo.log");
  script(root, "bin/rust-anything", fakeRustAnything(rustAnythingLog));
  script(root, "bin/cargo", `echo "$CARGO_HOME|$*" >>'${cargoLog}'; test ! -e '${root}/cargo-fails'`);
  put(root, ".porter-home/fake-porter.json", JSON.stringify(calls));

  const env: NodeJS.ProcessEnv = {
    HOME: join(root, "home"),
    PATH: `${join(root, "bin")}:${process.env["PATH"]}`,
    CARGO_HOME: join(root, "cargo-home"),
    MOONRUST_PORTER_CMD: join(import.meta.dirname, "fake-porter.mjs"),
  };
  const runsDir = join(root, "runs");
  const lines = (path: string): string[] => (readIfExists(path) ?? "").split("\n").filter(Boolean);
  const ledger = (): LedgerEntry[] => readLedger(runsDir, NIGHT);

  return {
    root,
    targets,
    config,
    env,
    runsDir,
    unitDir: join(runsDir, NIGHT, "ms"),
    run: (overrides: NodeJS.ProcessEnv = {}, watchman?: ModelProvider) =>
      runShift({
        root,
        night: NIGHT,
        config,
        env: { ...env, ...overrides },
        // Nothing listens there: no test reaches a real model.
        smokeBaseUrl: "http://127.0.0.1:9",
        watchmanBaseUrl: "http://127.0.0.1:9",
        ...(watchman && { watchman }),
      }),
    ledger,
    /** `step try status` for each unit line, in order, without the report's and the resume notes. */
    steps: () =>
      ledger()
        .filter((entry) => entry.unit !== "_report" && entry.step !== "resume")
        .map((entry) => `${entry.step} ${entry.try} ${entry.status}`),
    data: (step: string) =>
      ledger().findLast((entry) => entry.step === step)?.data as Record<string, unknown> | undefined,
    porterCalls: () => readJsonl<PorterLog>(join(root, ".porter-home/fake-calls.jsonl")),
    rustAnythingCalls: () =>
      lines(rustAnythingLog).map((line) => {
        const [cwd, cargoHome, targetDir, key, args = ""] = line.split("|");
        return { cwd, cargoHome, targetDir, key, args, command: args.split(" ")[0] };
      }),
    cargoCalls: () => lines(cargoLog),
    remove: (path: string) => rmSync(join(root, path), { force: true }),
  };
}
