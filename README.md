# Moonrust (working name)

Overnight Rust viability lab for the WeMakeDevs × Sonar × Future AGI "Night Shift" hackathon: an Omega workflow runs [rust-anything](https://github.com/erkamyaman/rust-anything), Tirion writes the Rust ports, and a morning report says whether each port is worth shipping.

**Status (2026-12-20): in progress.** See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/tirion-log.md](docs/tirion-log.md).

- **Built:** the watchdog, the Omega workflow (port, verify, benchmark, record, then fuzz until the deadline), the Porter (Tirion) with its guards, the Shift Lead and Reporter, the morning report, live views, pull-the-plug, proof, preflight and tests.
- **Results so far:** `vercel/ms` ported with real models, 1193 of 1193 recorded cases and the gate passing. Rust is slower per call (0.26x to 0.33x), so the verdict is to keep the original.
- **First full-length run:** 6 h 44 m, 77 million fresh fuzz cases, 0 mismatches. It started from an already-passing port and the machine was used during it, so it does not count as the untouched run ([evidence](docs/evidence/2026-12-20-final-run/README.md)).
- **Not done yet:** an untouched run from empty stubs, the recorded pull-the-plug demo, the kill test, more targets and demo apps, and the SonarQube loop on ports.

**AI tools:** Tirion writes the product code. Claude Code did setup, research, the design notes and the prompts.

## Setup

Needs Node 22.18+, Rust 1.97+, Python 3, rust-anything 6.1.0 and Tirion. Copy `.env.example` to `.env`, then `npm install --ignore-scripts`.

Run a night with `npm run night`; tests with `npm test`.
