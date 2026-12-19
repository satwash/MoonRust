# Morning report, night 2026-12-19-3

On the night of 2026-12-19-3, 1 unit was worked on with 0 restarts. Out of 1 units, 0 passed and 1 was parked. The parked unit reached 3 attempts without passing, ending because the gate failed on clippy and panics, despite passing 1193 cases out of 1193 cases total. During the session, there were 59 porter model requests and 1 watchman model call. No hours were logged as filled.

_Written by the Reporter (model); its numbers were checked against the ledger._

## Units

| Unit | Verdict | Cases passed/total | Attempts verified | Resumes | Porter model requests | Watchman calls |
| --- | --- | --- | --- | --- | --- | --- |
| ms | PARKED | 1193/1193 | 3 | 0 | 59 | 1 |

- **ms: PARKED.** 3 attempts without passing; last: gate failed: clippy, panics

## Speed

No speed was recorded: only a unit that passes is benchmarked.

## Filling the night

Nothing to fill: no unit had passed and none could be retried after a provider error.

## Shift Lead

- **ms: retry.** Both attempts failed on the exact same clippy `collapsible_if` lint without making progress on fixing it. This is a simple syntax fix. Hint: Fix the clippy `collapsible_if` lint at src/port.rs:43 by combining the nested `if` statements into a single `if let` guard or expression using pattern matching.

## Model calls

Porter model requests: 59. Watchman model calls: 2.

## Workflow

### ms

```mermaid
flowchart TD
  n_input(["input"])
  n_start[["start: passed"]]
  n_fetch[["fetch: passed"]]
  n_port_1[["port-1: passed"]]
  n_verify_1[["verify-1: failed"]]
  n_port_2[["port-2: passed"]]
  n_verify_2[["verify-2: failed"]]
  n_shift_lead["shift-lead: passed"]
  n_port_3[["port-3: passed"]]
  n_verify_3[["verify-3: parked"]]
  n_bench[["bench: not run"]]
  n_record[["record: parked"]]
  n_input --> n_start
  n_start --> n_fetch
  n_fetch --> n_port_1
  n_port_1 --> n_verify_1
  n_verify_1 --> n_port_2
  n_port_2 --> n_verify_2
  n_verify_2 -->|"both failed"| n_shift_lead
  n_shift_lead --> n_port_3
  n_port_3 --> n_verify_3
  n_verify_3 --> n_bench
  n_bench --> n_record
  n_verify_2 -.->|"fallback"| n_port_3
```

## Who did what

```text
night 2026-12-19-3
├─ watchdog
│  ├─ shift-start
│  │  └─ attempt 1: started · Watchdog
│  └─ shift-exit
│     └─ attempt 1: finished · Watchdog
├─ ms
│  ├─ start
│  │  └─ attempt 1: done · Omega step
│  ├─ fetch
│  │  └─ attempt 1: done · tool, no model
│  ├─ port
│  │  ├─ attempt 1: quota, retry, switch, done · Tirion (model)
│  │  ├─ attempt 2: switch, done · Tirion (model)
│  │  └─ attempt 3: switch, done · Tirion (model)
│  ├─ verify
│  │  ├─ attempt 1: failed · tool, no model
│  │  ├─ attempt 2: failed · tool, no model
│  │  └─ attempt 3: parked · tool, no model
│  ├─ shift-lead
│  │  └─ attempt 3: done · Watchman (model)
│  └─ record
│     └─ attempt 1: parked · Omega step
├─ fill
│  ├─ fill
│  │  └─ attempt 1: filling · Omega step
│  └─ fill-end
│     └─ attempt 1: done · Omega step
└─ report
   └─ reporter
      └─ attempt 1: done · Watchman (model)
```

## Restarts

Shift restarts: 0.
No unit was resumed from a checkpoint.
