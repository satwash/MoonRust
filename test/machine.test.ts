import { describe, expect, it } from "vitest";
import { machineState, parseIdleSeconds, parsePower } from "../src/tools/machine.ts";
import { script, tempDir } from "./helpers.ts";

describe("the machine state of a heartbeat", () => {
  it("reads the idle time and the power source", () => {
    expect(parseIdleSeconds('  | "HIDIdleTime" = 4394791791\n')).toBe(4.4);
    expect(parsePower("Now drawing from 'AC Power'\n")).toBe("AC");
    expect(parsePower("Now drawing from 'Battery Power'\n -InternalBattery-0\n")).toBe("battery");
  });

  it("is null for what cannot be read", () => {
    const root = tempDir();
    const empty = script(root, "empty", "echo nothing useful");
    expect(machineState(root, empty, "/no/such/program")).toMatchObject({ hidIdleSeconds: null, power: null });
    expect(machineState(`${root}/missing`, empty, empty).diskFreeGB).toBeNull();
  });

  it("runs the two programs", () => {
    const root = tempDir();
    const ioreg = script(root, "ioreg", `echo '"HIDIdleTime" = 90000000000'`);
    const pmset = script(root, "pmset", `echo "Now drawing from 'AC Power'"`);
    expect(machineState(root, ioreg, pmset)).toMatchObject({ hidIdleSeconds: 90, power: "AC" });
  });
});
