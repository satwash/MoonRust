// What the heartbeat records about the Mac. A value that cannot be read is null, never a guess.
import { execFileSync } from "node:child_process";
import { statfsSync } from "node:fs";

export interface MachineState {
  /** Seconds since the last keyboard or mouse input. */
  hidIdleSeconds: number | null;
  power: "AC" | "battery" | null;
  diskFreeGB: number | null;
}

export function parseIdleSeconds(ioreg: string): number | null {
  const idle = [...ioreg.matchAll(/"HIDIdleTime"\s*=\s*(\d+)/g)].map((match) => Number(match[1]));
  return idle.length === 0 ? null : Math.round(Math.min(...idle) / 1e8) / 10;
}

export function parsePower(pmset: string): "AC" | "battery" | null {
  const source = /drawing from '(AC|Battery) Power'/.exec(pmset)?.[1];
  if (source === undefined) return null;
  return source === "AC" ? "AC" : "battery";
}

function output(program: string, args: string[]): string {
  try {
    // `ioreg` prints several hundred kB.
    const options = { encoding: "utf8", timeout: 5000, maxBuffer: 32 * 1024 * 1024 } as const;
    return execFileSync(program, args, { ...options, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

export function freeGB(folder: string): number | null {
  try {
    const { bavail, bsize } = statfsSync(folder);
    return Math.round((bavail * bsize) / 1e8) / 10;
  } catch {
    return null;
  }
}

/** `folder` names the disk whose free space is reported. */
export function machineState(folder: string, ioreg = "/usr/sbin/ioreg", pmset = "/usr/bin/pmset"): MachineState {
  return {
    hidIdleSeconds: parseIdleSeconds(output(ioreg, ["-c", "IOHIDSystem"])),
    power: parsePower(output(pmset, ["-g", "batt"])),
    diskFreeGB: freeGB(folder),
  };
}
