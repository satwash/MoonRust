# Morning report, night 2026-12-19-4

In the porting session on 2026-12-19-4, lasting 0.38 hours, 1 unit passed with 0 mismatches and 0 fixes passed. Fuzz testing ran 2560 rounds with 2929536 fresh cases and 0 failures. The unit tested 1193 cases total, passing 1193 in 2 attempts with 25 porter model requests. Speedups for the Rust version were 0.29 for ms, 0.30 for parse, 0.38 for parseStrict, and 0.26 for format, showing the Rust version was slower across all functions.

_Written by the Reporter (model); its numbers were checked against the ledger._

## Units

| Unit | Verdict | Cases passed/total | Attempts verified | Resumes | Porter model requests | Watchman calls |
| --- | --- | --- | --- | --- | --- | --- |
| ms | PASSED | 1193/1193 | 2 | 0 | 25 | 0 |

- **ms: PASSED.** diff 1193/1193 and gate passed

## Speed

| Unit | Function | Cases | Original ns/call | Rust ns/call | Speedup |
| --- | --- | --- | --- | --- | --- |
| ms | `ms` | 319 | 303.7 | 1032.0 | 0.29× |
| ms | `parse` | 271 | 118.2 | 393.6 | 0.30× |
| ms | `parseStrict` | 269 | 153.7 | 404.2 | 0.38× |
| ms | `format` | 334 | 229.9 | 882.6 | 0.26× |

## Filling the night

Hours after the first pass: 0.38. It ran until the fill deadline.
Fuzz rounds: 2560. Fresh cases: 2929536.
No mismatch was found.
Units whose verdict changed: none.

## Shift Lead

The Shift Lead was not needed.

## Model calls

Porter model requests: 25. Watchman model calls: 1.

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
  n_verify_2[["verify-2: passed"]]
  n_shift_lead["shift-lead: not run"]
  n_port_3[["port-3: not run"]]
  n_verify_3[["verify-3: not run"]]
  n_bench[["bench: passed"]]
  n_record[["record: passed"]]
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
night 2026-12-19-4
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
│  │  └─ attempt 2: switch, done · Tirion (model)
│  ├─ verify
│  │  ├─ attempt 1: failed · tool, no model
│  │  └─ attempt 2: passed · tool, no model
│  ├─ bench
│  │  └─ attempt 1: done · tool, no model
│  ├─ record
│  │  └─ attempt 1: passed · Omega step
│  ├─ fuzz
│  │  ├─ attempt 1: fuzzing, done · tool, no model
│  │  ├─ attempt 2: fuzzing, done · tool, no model
│  │  ├─ attempt 3: fuzzing, done · tool, no model
│  │  ├─ attempt 4: fuzzing, done · tool, no model
│  │  └─ attempt 5: fuzzing, done · tool, no model
│  └─ bench-final
│     └─ attempt 1: done · tool, no model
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
