#!/usr/bin/env node
// A stand-in for Tirion, so the pipeline runs without a model. Run the real `vercel/ms` unit with it:
//
//   source ../.toolchain/env.sh
//   MOONRUST_PORTER_CMD=test/fake-porter.mjs node src/watchdog.ts
//
// By itself it changes nothing and reports success, so the unit ends parked after 3 attempts. Tests
// script it with $TIRION_HOME/fake-porter.json: a list of calls, the last one repeating. A call may
// have `write` (path to content; relative to the targets repo, or starting with $CARGO_HOME),
// `shell` (a command run in the targets repo), `hook` (tool payloads for the --hooks-config hook),
// `stderr` (lines), `result` (merged into the result JSON; null prints none), `exit`, `hang`,
// `delaySeconds` (waits after `stderr`, before the result), `killShift`. Each call is logged to $TIRION_HOME/fake-calls.jsonl.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
const home = process.env.TIRION_HOME;
const targets = option("-C");
const task = readFileSync(0, "utf8");

const read = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};
const log = join(home, "fake-calls.jsonl");
const number = (read(log) ?? "").split("\n").filter(Boolean).length;
// Never a key on disk: the real one is here when the fake runs with .env loaded.
const env = Object.fromEntries(
  Object.entries(process.env).map(([name, value]) => [name, /KEY|TOKEN/.test(name) ? "<set>" : value]),
);
appendFileSync(log, `${JSON.stringify({ args, task, env, pid: process.pid })}\n`);

const script = JSON.parse(read(join(home, "fake-porter.json")) ?? "[{}]");
const call = script[Math.min(number, script.length - 1)];

for (const [path, content] of Object.entries(call.write ?? {})) {
  const full = resolve(targets, path.replace("$CARGO_HOME", process.env.CARGO_HOME));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}
if (call.shell) spawnSync("/bin/sh", ["-c", call.shell], { cwd: targets, stdio: "ignore" });
for (const payload of call.hook ?? []) {
  const { hooks } = JSON.parse(readFileSync(option("--hooks-config"), "utf8"));
  const [{ command }] = hooks.PreToolUse[0].hooks;
  spawnSync("/bin/sh", ["-c", command], { input: JSON.stringify({ cwd: targets, ...payload }), stdio: ["pipe", "ignore", "ignore"] });
}
for (const line of call.stderr ?? []) process.stderr.write(`${line}\n`);
if (call.killShift) {
  execFileSync("/bin/kill", ["-9", String(process.ppid)]);
  process.exit(1);
}

if (call.hang) {
  setInterval(() => {}, 1000);
} else {
  await new Promise((done) => setTimeout(done, (call.delaySeconds ?? 0) * 1000));
  if (call.result !== null) {
    const result = {
      schema_version: 1,
      session_id: "sess_fake",
      outcome: { status: "completed" },
      final_text: "fake",
      tools: { calls: 0 },
      model_steps: 1,
      usage: { turn: { provider_request_attempts: 1 } },
      ...call.result,
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }
  process.exitCode = call.exit ?? 0;
}
