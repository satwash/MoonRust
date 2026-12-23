# Morning report, night 2026-12-19-5

On the night of 2026-12-19-5, porting functions to Rust took 6.74 hours, running 67590 fuzz rounds and 77345819 fresh cases with 0 mismatches and 0 fixes passed. One unit passed with 1193 cases passed out of 1193, after 1 attempts. The speedup was 0.29 for 319 cases of ms, 0.28 for 271 cases of parse, 0.33 for 269 cases of parseStrict, and 0.26 for 334 cases of format. The final verdict was to KEEP the original. Porter model requests totaled 8 and watchman model calls were 0.

_Written by the Reporter (model); its numbers were checked against the ledger._

## Units

| Unit | Verdict | Worth it | Cases passed/total | Attempts verified | Resumes | Porter model requests | Watchman calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ms | PASSED | KEEP the original | 1193/1193 | 1 | 0 | 8 | 0 |

"Worth it" is per call, measured on the recorded cases, not in an application.

- **ms: PASSED.** diff 1193/1193 and gate passed

## Speed

| Unit | Function | Cases | Original ns/call | Rust ns/call | Speedup |
| --- | --- | --- | --- | --- | --- |
| ms | `ms` | 319 | 152.1 | 523.4 | 0.29× |
| ms | `parse` | 271 | 57.8 | 204.8 | 0.28× |
| ms | `parseStrict` | 269 | 69.2 | 207.7 | 0.33× |
| ms | `format` | 334 | 118.8 | 455.9 | 0.26× |

## Proof

🌙 MoonRust night 2026-12-19-5: 6h44m · touched at 05:50:27 · ms PASSED 1193/1193, speed-up 0.26–0.33× per call · gate OK

- ✓ ran 23:55:25 -> 06:40:22 (6h44m, completed)
- ✓ heartbeats: 81 (expected about 81) · hash chain: build 04
- ✓ largest gap 5m00s: none over 10 min
- ✗ keyboard/mouse input at 05:50:27, during the night
- ✗ on battery at 01:05:33
- – sleep: power.log MISSING (build 04)
- ✓ restarts: 0
- ✓ ledger: 178 lines, no duplicate keys
- ✓ ms: PASSED · tests 1193/1193 · gate passed · speed-up 0.26–0.33× per call
- ✓ Sonar gate: OK (SonarCloud, main, now)
- – report sent: MISSING (build 04: nothing is sent)
- ✓ screenshots: 401, first 23:55:26, last 06:39:29

**NIGHT FAILED**

## Filling the night

Hours after the first pass: 6.74. It ran until the fill deadline.
Fuzz rounds: 67590. Fresh cases: 77345819.
No mismatch was found.
Units whose verdict changed: none.

## Shift Lead

The Shift Lead was not needed.

## Model calls

Porter model requests: 8. Watchman model calls: 1.

## Workflow

### ms

```mermaid
flowchart TD
  n_input(["input"])
  n_start[["start: passed"]]
  n_fetch[["fetch: passed"]]
  n_port_1[["port-1: passed"]]
  n_verify_1[["verify-1: passed"]]
  n_port_2[["port-2: not run"]]
  n_verify_2[["verify-2: not run"]]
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
night 2026-12-19-5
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
│  │  └─ attempt 1: quota, retry, switch, done · Tirion (model)
│  ├─ verify
│  │  └─ attempt 1: passed · tool, no model
│  ├─ bench
│  │  └─ attempt 1: done · tool, no model
│  ├─ record
│  │  └─ attempt 1: passed · Omega step
│  ├─ fuzz
│  │  ├─ attempt 1: fuzzing, done · tool, no model
│  │  ├─ attempt 2: fuzzing, done · tool, no model
│  │  ├─ attempt 3: fuzzing, done · tool, no model
│  │  ├─ attempt 4: fuzzing, done · tool, no model
│  │  ├─ attempt 5: fuzzing, done · tool, no model
│  │  ├─ attempt 6: fuzzing, done · tool, no model
│  │  ├─ attempt 7: fuzzing, done · tool, no model
│  │  ├─ attempt 8: fuzzing, done · tool, no model
│  │  ├─ attempt 9: fuzzing, done · tool, no model
│  │  ├─ attempt 10: fuzzing, done · tool, no model
│  │  ├─ attempt 11: fuzzing, done · tool, no model
│  │  ├─ attempt 12: fuzzing, done · tool, no model
│  │  ├─ attempt 13: fuzzing, done · tool, no model
│  │  ├─ attempt 14: fuzzing, done · tool, no model
│  │  ├─ attempt 15: fuzzing, done · tool, no model
│  │  ├─ attempt 16: fuzzing, done · tool, no model
│  │  ├─ attempt 17: fuzzing, done · tool, no model
│  │  ├─ attempt 18: fuzzing, done · tool, no model
│  │  ├─ attempt 19: fuzzing, done · tool, no model
│  │  ├─ attempt 20: fuzzing, done · tool, no model
│  │  ├─ attempt 21: fuzzing, done · tool, no model
│  │  ├─ attempt 22: fuzzing, done · tool, no model
│  │  ├─ attempt 23: fuzzing, done · tool, no model
│  │  ├─ attempt 24: fuzzing, done · tool, no model
│  │  ├─ attempt 25: fuzzing, done · tool, no model
│  │  ├─ attempt 26: fuzzing, done · tool, no model
│  │  ├─ attempt 27: fuzzing, done · tool, no model
│  │  ├─ attempt 28: fuzzing, done · tool, no model
│  │  ├─ attempt 29: fuzzing, done · tool, no model
│  │  ├─ attempt 30: fuzzing, done · tool, no model
│  │  ├─ attempt 31: fuzzing, done · tool, no model
│  │  ├─ attempt 32: fuzzing, done · tool, no model
│  │  ├─ attempt 33: fuzzing, done · tool, no model
│  │  ├─ attempt 34: fuzzing, done · tool, no model
│  │  ├─ attempt 35: fuzzing, done · tool, no model
│  │  ├─ attempt 36: fuzzing, done · tool, no model
│  │  ├─ attempt 37: fuzzing, done · tool, no model
│  │  ├─ attempt 38: fuzzing, done · tool, no model
│  │  ├─ attempt 39: fuzzing, done · tool, no model
│  │  ├─ attempt 40: fuzzing, done · tool, no model
│  │  ├─ attempt 41: fuzzing, done · tool, no model
│  │  ├─ attempt 42: fuzzing, done · tool, no model
│  │  ├─ attempt 43: fuzzing, done · tool, no model
│  │  ├─ attempt 44: fuzzing, done · tool, no model
│  │  ├─ attempt 45: fuzzing, done · tool, no model
│  │  ├─ attempt 46: fuzzing, done · tool, no model
│  │  ├─ attempt 47: fuzzing, done · tool, no model
│  │  ├─ attempt 48: fuzzing, done · tool, no model
│  │  ├─ attempt 49: fuzzing, done · tool, no model
│  │  ├─ attempt 50: fuzzing, done · tool, no model
│  │  ├─ attempt 51: fuzzing, done · tool, no model
│  │  ├─ attempt 52: fuzzing, done · tool, no model
│  │  ├─ attempt 53: fuzzing, done · tool, no model
│  │  ├─ attempt 54: fuzzing, done · tool, no model
│  │  ├─ attempt 55: fuzzing, done · tool, no model
│  │  ├─ attempt 56: fuzzing, done · tool, no model
│  │  ├─ attempt 57: fuzzing, done · tool, no model
│  │  ├─ attempt 58: fuzzing, done · tool, no model
│  │  ├─ attempt 59: fuzzing, done · tool, no model
│  │  ├─ attempt 60: fuzzing, done · tool, no model
│  │  ├─ attempt 61: fuzzing, done · tool, no model
│  │  ├─ attempt 62: fuzzing, done · tool, no model
│  │  ├─ attempt 63: fuzzing, done · tool, no model
│  │  ├─ attempt 64: fuzzing, done · tool, no model
│  │  ├─ attempt 65: fuzzing, done · tool, no model
│  │  ├─ attempt 66: fuzzing, done · tool, no model
│  │  ├─ attempt 67: fuzzing, done · tool, no model
│  │  ├─ attempt 68: fuzzing, done · tool, no model
│  │  ├─ attempt 69: fuzzing, done · tool, no model
│  │  ├─ attempt 70: fuzzing, done · tool, no model
│  │  ├─ attempt 71: fuzzing, done · tool, no model
│  │  ├─ attempt 72: fuzzing, done · tool, no model
│  │  ├─ attempt 73: fuzzing, done · tool, no model
│  │  ├─ attempt 74: fuzzing, done · tool, no model
│  │  ├─ attempt 75: fuzzing, done · tool, no model
│  │  ├─ attempt 76: fuzzing, done · tool, no model
│  │  ├─ attempt 77: fuzzing, done · tool, no model
│  │  ├─ attempt 78: fuzzing, done · tool, no model
│  │  ├─ attempt 79: fuzzing, done · tool, no model
│  │  ├─ attempt 80: fuzzing, done · tool, no model
│  │  └─ attempt 81: fuzzing, done · tool, no model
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
