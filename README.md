# 🌙 Moonrust

### Rewrite it in Rust? **Sleep on it.**

<p align="center">
  <img src="docs/img/meme-reimplement.png" height="340" alt="You can't just reimplement everything in Rust. That's where you're wrong, kiddo.">
  &nbsp;
  <img src="docs/img/anthropic-rattle.png" height="440" alt="The anthropics/rattle repository on GitHub: a Rust-like, dependently-typed language, 87.7% Rust, 28.3k stars.">
</p>

## Rust is having a moment

Days ago Anthropic published **[Rattle](https://github.com/anthropics/rattle)**: a Rust-like, dependently typed language built to prove programs correct all the way down to the machine code, with memory safety by default. It is a research preview (their words), but it is written **almost entirely in Rust (about 88%)**, and it passed **28,000 stars within days** of its first commit.

Whatever becomes of Rattle, the direction is hard to miss: memory-safe, verifiable code is where the tools are heading, and every team will be asked *"should we move this to Rust?"*

**So why Moonrust?** Because "you can't just reimplement everything in Rust" is wrong: fine, you *can*. The real question is whether you **should**. Moonrust is a night-shift crew of AI agents that tries the rewrite for you while you sleep, **proves the Rust behaves exactly like the original**, **measures the speed in a real app**, and leaves a morning report that is allowed to say *"don't bother."* Evidence instead of vibes.

## How it works in 2 minutes

[Tirion](https://github.com/tirioncode/tirion) writes the Rust, [Omega](https://github.com/future-agi/omega) keeps the crew going all night, [SonarQube](https://sonarcloud.io/project/overview?id=satwash_MoonRust) checks the code.

**clock in → Tirion ports the function → every recorded behaviour is replayed → millions of random inputs are thrown at it → speed is measured → clock out with a verdict.**

## The crew

| Who | Job | Model? |
| --- | --- | --- |
| Watchdog | Restarts a crashed shift, heartbeat every 5 minutes | No |
| Omega workflow | Runs each step, checkpoints after it, resumes after a kill | No |
| **Porter (Tirion)** | Writes the Rust port, called as a command like any worker | Yes |
| Shift Lead | After two failures: retry with a hint, or give up | Yes, small |
| Reporter | Writes the report's summary | Yes, small |

```mermaid
flowchart LR
  W[Watchdog] --> O[Omega workflow]
  O --> P[Porter: Tirion writes the Rust]
  P --> V{build, compare, gate}
  V -- fails --> P
  V -- fails twice --> L[Shift Lead: retry or park]
  L --> P
  V -- passes --> B[benchmark]
  B --> F[fuzz until morning]
  F --> R[Reporter: morning report]
```

Building, comparing, fuzzing and benchmarking are plain tools. **A model never decides whether its own port passed.** Design: [ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Built with:** Tirion wrote all the product code, tests and every `port.rs` ([sessions](docs/tirion-log.md), [logs](docs/evidence/tirion-sessions/)). SonarQube checks every push, and Tirion fixed what it found ([rounds](docs/tirion-log.md#sonarqube-fix-rounds)); it does not yet check the ports written at night. Claude Code planned the work, wrote the prompts and docs, and reviewed Tirion's output.

### ✅ Checked by SonarQube

<p align="center">
  <img src="docs/img/sonar-gate.png" width="49%" alt="SonarQube Cloud: quality gate passed, 0 issues, 0.0% duplications, 89.5% coverage">
  <img src="docs/img/sonar-fixed.png" width="49%" alt="SonarQube Cloud: 11 issues fixed">
</p>

**Quality gate: Passed** on `main` · **0** open issues · **0.0%** duplication · **89.5%** coverage · **4.9k** lines of code. Every one of the **11** issues SonarQube found is now fixed, including two high-severity security findings. [Open the project →](https://sonarcloud.io/project/overview?id=satwash_MoonRust)

### What watching it looks like

<p align="center">
  <img src="docs/img/live-view-night.png" width="760" alt="The four-pane live view: Omega spine, Tirion porter, Watchmen and Processes.">
</p>

| Pane | What you can see |
| --- | --- |
| **Omega spine** (top left) | Every step is checkpointed. Here `ms` is in its `fuzz` step. |
| **Tirion porter** (top right) | The main model hit Google's daily quota (`RESOURCE_EXHAUSTED`), the crew **switched to `gemini-3.5-flash-lite` by itself**, and the port step finished in 14 s with 7 tool calls. |
| **Watchmen** (bottom left) | A heartbeat every 5 minutes, and the hook's verdict on each of Tirion's tool calls (`allow read_slice`, `allow Bash`, ...). |
| **Processes** (bottom right) | The tree of what is running: watchdog, shift, then `rust-anything fuzz`. These are exactly the processes `npm run plug` kills. |

## The night run

19 Dec 23:55 → 20 Dec 06:40: **6 h 44 m**, 0 restarts, ended by itself ([evidence](docs/evidence/2026-12-20-final-run/README.md)).

Evidence from that night:

| File | What it holds |
| --- | --- |
| [`ledger.jsonl`](docs/evidence/2026-12-20-final-run/ledger.jsonl) | Every step, retry and model switch, with timestamps (178 lines) |
| [`heartbeat.jsonl`](docs/evidence/2026-12-20-final-run/heartbeat.jsonl) | 81 heartbeats, one every 5 minutes, with power and idle time |
| [`MORNING_REPORT.md`](docs/evidence/2026-12-20-final-run/MORNING_REPORT.md) | The report the crew left in the morning |
| [`ms/porter-a1.log`](docs/evidence/2026-12-20-final-run/ms/porter-a1.log) | Tirion's port attempt, tool call by tool call |
| [`ms/omega-events.jsonl`](docs/evidence/2026-12-20-final-run/ms/omega-events.jsonl) | Omega's own events: steps started, finished, checkpointed |

## ⚡ The result: same app, same answers, 1.5× faster

> [!TIP]
> **🦀 We moved an app's whole hot loop to Rust.** A log report that adds up every duration in a log (`30s`, `2 days`, ...) with [`vercel/ms`](https://github.com/vercel/ms) now does the whole log in **one Rust call**.
>
> **🏆 Verdict: up to 1.59× faster, with identical results on every log we threw at it.**

| 📄 Log lines | 🐢 Before (TypeScript) | 🦀 After (Rust) | 🚀 Speed-up |
| ---: | ---: | ---: | :---: |
| 100 | 0.027 ms | 0.018 ms | **1.54×** |
| 10,000 | 2.78 ms | 1.83 ms | **1.51×** |
| 1,000,000 | 314.5 ms | 198.0 ms | **1.59×** |

✅ 867 / 867 recorded cases match · ✅ quality gate passed · ✅ written by Tirion · Median of 15 runs on an Apple M4.

### 🔍 How we got there

The crew ported `ms` overnight and put it through the wringer:

| | |
| --- | --- |
| ✅ Recorded behaviours | **1193 / 1193** match, gate passed |
| 🎲 Fresh random inputs | **77,345,819**, 0 mismatches |
| 🦀 Rust on its own | **2.0–3.0× faster** |
| 🐌 Called once per line from JS | **0.26–0.33×** (slower!) |
| 🚀 One call for the whole log | **1.51–1.59× faster** |

<!-- MEME SLOT 2 (after the twist): e.g. "Rust is blazingly fast" vs "the JS-to-Rust bridge". Save as docs/img/ and add an <img> here. -->

## 🌅 The morning report

You go to bed with a question. You wake up to an answer.

> ### 🌙 Moonrust · night of 19–20 Dec
> **6 h 44 m** on its own · **0** restarts · Shift Lead not needed
>
> ✅ **`ms` PASSED** · 1193 / 1193 recorded cases · quality gate passed<br>
> 🎲 **77,345,819** fresh random inputs · **0** mismatches<br>
> 🐢 **0.26–0.33×** per call: crossing into Rust costs more than the work
>
> 🧾 **Verdict: KEEP the original**
>
> 📄 [Read the full report →](docs/evidence/2026-12-20-final-run/MORNING_REPORT.md)

Inside the full report: the workflow graph, a who-did-what tree for every agent, a restart table, and a **proof section that lists what the logs do *not* prove**. An honest report beats a pretty one.

<!-- MEME SLOT 3 (the verdict): e.g. an honest agent saying "no", or "it's not much, but it's honest work". -->

## Run it

Only tried on macOS. Needs Node 22.18+, Rust 1.97+, Python 3, [rust-anything](https://github.com/erkamyaman/rust-anything) 6.1.0, [Tirion](https://github.com/tirioncode/tirion) 0.5 and a Gemini API key.

```sh
git clone https://github.com/satwash/MoonRust.git && cd MoonRust
cp .env.example .env            # add GEMINI_API_KEY
npm install --ignore-scripts
```

The code to port lives in its own git repo next to this one:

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

| Command | What it does |
| --- | --- |
| `npm run preflight` | Checks tools, keys, power and sleep settings |
| `npm run night` | Runs a night (up to 7 hours); create a `STOP` file to end it cleanly |
| `npm run show` | Live four-pane view in `tmux` |
| `npm run plug` | Pull the plug while Tirion is mid-write |
| `npm run proof` | What a night's logs prove, and what they don't |
| `npm test` | Tests |

The night is written to `runs/<date>/`: ledger, heartbeats and `MORNING_REPORT.md`. When the main model's daily quota runs out, the crew switches to the smaller one and logs it.

## Licence

MIT. `vercel/ms` is MIT, © Vercel. rust-anything does the recording, comparing, fuzzing and benchmarking.
