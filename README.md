# Moonrust (working name)

Overnight Rust viability lab for the WeMakeDevs × Sonar × Future AGI "Night Shift" hackathon: an Omega workflow runs [rust-anything](https://github.com/erkamyaman/rust-anything), Tirion writes the Rust ports, and a morning report says whether each port is worth shipping.

**Status (2026-12-19): in progress.** See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/tirion-log.md](docs/tirion-log.md).

- **Built:** the watchdog, the Omega workflow for one unit (port, verify, benchmark, record), the Porter (Tirion) with its guards, and tests. The first target, `vercel/ms`, has run end to end with a stand-in in place of the model.
- **Not built yet:** the morning report and watchman agents, fuzzing through the rest of the night, the live views and pull-the-plug demo, the kill test, and the SonarQube loop on ports.
- **No results yet:** no real model port and no overnight run.

**AI tools:** Tirion writes the product code. Claude Code did setup, research, the design notes and the prompts.

## Setup

Needs Node 22.18+, Rust 1.97+, Python 3, rust-anything 6.1.0 and Tirion. Copy `.env.example` to `.env`, then `npm install --ignore-scripts`.

Run a night with `npm run night`; tests with `npm test`.
