# Moonrust

**Should you rewrite that function in Rust? Moonrust finds out overnight, and checks the answer.**

A small crew of agents runs on [Omega](https://github.com/future-agi/omega). [Tirion](https://github.com/tirioncode/tirion) writes the Rust port. [rust-anything](https://github.com/erkamyaman/rust-anything) checks that it behaves exactly like the original. In the morning you get a report that says whether the port is worth it, and it is allowed to say no.

Built for the WeMakeDevs × Sonar × Future AGI "Night Shift" hackathon.

## What it found for `vercel/ms`

[`vercel/ms`](https://github.com/vercel/ms) turns `"2 days"` into milliseconds and back.

The port passed: **1193 of 1193** recorded cases, the quality gate, and then **77,345,819 fresh random cases with 0 mismatches**.

It is still not worth shipping call by call:

| Function | JavaScript | Rust, as your code calls it | Rust alone, without the crossing |
| --- | --- | --- | --- |
| `ms` | 152 ns | 523 ns (0.29×) | 75 ns (2.0× faster) |
| `parse` | 58 ns | 205 ns (0.28×) | 23 ns (2.5× faster) |
| `parseStrict` | 69 ns | 208 ns (0.33×) | 23 ns (3.0× faster) |
| `format` | 119 ns | 456 ns (0.26×) | 41 ns (2.9× faster) |

The Rust code is faster. Getting from JavaScript into Rust and back costs more than the work, so the verdict is **keep the original**. To gain anything, one call has to do more work.

Numbers from [`ledger.jsonl`](docs/evidence/2026-12-20-final-run/ledger.jsonl) (`bench-final`), on an Apple M4.

## Before and after: make one call do more

So we moved the caller into Rust too. The [demo app](docs/evidence/2026-12-20-demo-app/) reads a log and adds up every duration in it. **Before**, JavaScript calls `parse` once per line. **After**, one call takes the whole log.

| Log lines | Before (TypeScript) | After (Rust) | Speed-up |
| ---: | ---: | ---: | ---: |
| 100 | 0.027 ms | 0.018 ms | **1.54×** |
| 10,000 | 2.78 ms | 1.83 ms | **1.51×** |
| 1,000,000 | 314.5 ms | 198.0 ms | **1.59×** |

Same results on every log, 867 of 867 recorded cases match and the gate passes. Median of 15 runs with the cost of crossing included, on an Apple M4 ([log](docs/evidence/2026-12-20-demo-app/results.log), [second run](docs/evidence/2026-12-20-demo-app/results-rerun.log)). Tirion wrote this app and its port in a daytime build session; the overnight crew does not choose a bigger unit by itself yet.

## How it works

```mermaid
flowchart LR
  W[Watchdog] --> O[Omega workflow]
  O --> P[Porter: Tirion writes port.rs]
  P --> V{build, compare, gate}
  V -- fails --> P
  V -- fails twice --> L[Shift Lead: retry or park]
  L --> P
  V -- passes --> B[benchmark]
  B --> F[fuzz until morning]
  F --> R[Reporter: morning report]
```

| Who | What it does | Uses a model? |
| --- | --- | --- |
| Watchdog | Restarts a crashed shift, writes a heartbeat every 5 minutes, stops stuck steps | No |
| Omega workflow | Runs each step and saves a checkpoint after it | No |
| Porter (Tirion) | Writes the Rust port | Yes, Gemini |
| Shift Lead | After two failures, decides: retry with a hint, or park | Yes, small |
| Reporter | Writes the summary of the morning report | Yes, small |

Building, comparing, fuzzing and benchmarking are plain tool steps. A model never decides whether its own port passed. The full design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Why you can trust the answer

- The crew cannot pass any flag that accepts differences or loosens a check.
- The Porter may only edit the port and its dependencies. A hook refuses other writes, and the whole targets folder is compared with a snapshot before anything is verified.
- A port must match every recorded case **and** pass the gate (Clippy, no `.unwrap()`).
- The model writes the report's summary, but a number that is not in the night's ledger rejects it.

It has said no. One port stopped at [1174 of 1193](docs/evidence/2026-12-19-live-gemini-ms/) and another at [1070](docs/evidence/2026-12-19-live-gemini-ms-2/). One [matched all 1193 and was still parked](docs/evidence/2026-12-19-rehearsal-ms/) because the gate found a `.unwrap()`.

## The night run

19 December 23:55 to 20 December 06:40: **6 h 44 m**, no restarts, ended by itself at its deadline. [Morning report](docs/evidence/2026-12-20-final-run/MORNING_REPORT.md) · [evidence](docs/evidence/2026-12-20-final-run/README.md).

What you should know before counting it:

- The Mac was **used during the night** (keyboard or mouse input around 00:45–00:57 and at 05:50). The crew needed no input and got none, but the machine was not left untouched.
- It ran **on battery from about 01:05 to 03:50**.
- It **started from a port that had already passed** in an earlier rehearsal, so most of the night was fuzzing.
- The summary in that report says porting "took 6.74 hours". That was the whole night. The fault has since been fixed.

## Pull the plug

`npm run plug` kills the night while Tirion is in the middle of writing, starts it again, and checks that no finished step was redone. Omega checkpoints and an append-only ledger are what make that possible. `npm run plug -- --mark`, a real power cut and `npm run plug -- --check` do the same by hand.

So far it has [passed with a stand-in model](docs/evidence/2026-12-19-plug-test/). A recorded test on a real Tirion port is still to come.

## Run it

You need Node 22.18+, Rust 1.97+, Python 3, [rust-anything](https://github.com/erkamyaman/rust-anything) 6.1.0, [Tirion](https://github.com/tirioncode/tirion) 0.5 and a Gemini API key. It has been run on macOS only.

```sh
git clone https://github.com/satwash/MoonRust.git && cd MoonRust
cp .env.example .env            # add GEMINI_API_KEY
npm install --ignore-scripts
```

The code to port lives next to the project, in its own git repository. Set it up once:

```sh
mkdir -p ../moonrust-targets/ts && git -C ../moonrust-targets init
git clone https://github.com/vercel/ms.git ../moonrust-targets/ts/ms && cd ../moonrust-targets/ts/ms
git checkout 4ff48ce && mv .git ../../../ms-upstream.git
npx -y pnpm@10.33.0 install --frozen-lockfile --ignore-scripts
rust-anything analyze .
rust-anything bridge . src/index.ts --kind napi
rust-anything record rust/index-rs --from-tests -- npx jest
cd -
```

Then:

| Command | What it does |
| --- | --- |
| `npm run preflight` | Checks tools, keys, power and sleep settings |
| `npm run night` | Runs a night (up to 7 hours) |
| `npm run show` | Live view of the crew in `tmux` |
| `npm run watch` | The same in one terminal |
| `npm run plug` | The pull-the-plug test, while a port is being written |
| `npm run proof` | What the logs prove about a night, and what they do not |
| `npm test` | Tests |

The night is written to `runs/<date>/`: ledger, heartbeats and `MORNING_REPORT.md`. Create a file called `STOP` to end it cleanly.

On Gemini's free tier the main model allows about 20 requests a day. When it runs out, the crew switches to the smaller model by itself and says so in the log.

## Built with Tirion, checked by SonarQube

Tirion wrote the product code, the tests and every `port.rs`. Each session is listed with its prompt in [docs/tirion-log.md](docs/tirion-log.md), and the logs are in [docs/evidence/tirion-sessions](docs/evidence/tirion-sessions/). [SonarQube Cloud](https://sonarcloud.io/project/overview?id=satwash_MoonRust) checks every push, and its findings were sent back to Tirion to fix.

**Other AI tools:** Claude Code planned the work, wrote the prompts and these documents, ran the checks and reviewed Tirion's output.

## Not done yet

- SonarQube checks Moonrust's own code, **not the ports the crew writes at night**. Sending those findings back to Tirion, and merging only when they pass, is designed but not built.
- One target only.
- No repeated kill test.
- No sleep log or tamper-evident heartbeat chain.

## Licence and credits

MIT. `vercel/ms` is MIT, © Vercel. rust-anything does the recording, comparing, fuzzing and benchmarking.
