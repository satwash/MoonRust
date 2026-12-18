# Moonrust (working name)

Overnight Rust viability lab for the WeMakeDevs × Sonar × Future AGI "Night Shift" hackathon: an Omega workflow runs [rust-anything](https://github.com/erkamyaman/rust-anything), Tirion writes the Rust ports, and a morning report says whether each port is worth shipping.

**Status:** design and build prompts are ready; no product code yet. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**AI tools:** Tirion writes the product code. Claude Code did setup, research, the design notes and the prompts.

## Setup

Needs Node 22.18+, Rust 1.97+, Python 3, rust-anything 6.1.0 and Tirion. Copy `.env.example` to `.env`, then `npm install --ignore-scripts`.
