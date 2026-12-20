import { describe, expect, it } from "vitest";
import { Bus } from "../src/bus";
import { CPU6502 } from "../src/cpu6502";
import { ROM_DATA } from "../src/rom";

function runUntilWait(cpu: CPU6502, bus: Bus, maxCycles = 4_000_000): string {
  let cycles = 0;
  while (cycles < maxCycles) {
    const stepCycles = cpu.step();
    if (bus.waitingForInput) {
      break;
    }
    cycles += stepCycles;
  }
  return bus.drainOutput();
}

function bootBasic(cpu: CPU6502, bus: Bus): string {
  cpu.reset();
  let output = runUntilWait(cpu, bus);

  // OSI MS-BASIC prompts for MEMORY SIZE? and TERMINAL WIDTH? before OK
  if (output.includes("MEMORY SIZE")) {
    bus.enqueueInput("\r");
    output += runUntilWait(cpu, bus, 4_000_000);
  }
  if (output.includes("TERMINAL WIDTH")) {
    bus.enqueueInput("\r");
    output += runUntilWait(cpu, bus, 4_000_000);
  }
  return output;
}

describe("Microsoft BASIC 6502 ROM integration", () => {
  it("boots to OK prompt with 32 KB default and evaluates PRINT 2+2", () => {
    const bus = new Bus(ROM_DATA);
    const cpu = new CPU6502(bus);

    const bootOut = bootBasic(cpu, bus);
    expect(bootOut).toContain("31999 BYTES FREE");
    expect(bootOut).toContain("OK");

    bus.enqueueInput("PRINT 2+2\r");
    const out = runUntilWait(cpu, bus);
    expect(out).toContain("4");
    expect(out).toContain("OK");
  });

  it("boots with 54 KB expanded RAM (54527 BYTES FREE) and evaluates PRINT 2+2", () => {
    const bus = new Bus(ROM_DATA, 54);
    const cpu = new CPU6502(bus);

    const bootOut = bootBasic(cpu, bus);
    expect(bootOut).toContain("54527 BYTES FREE");
    expect(bootOut).toContain("OK");

    bus.enqueueInput("PRINT 2+2\r");
    const out = runUntilWait(cpu, bus);
    expect(out).toContain("4");
    expect(out).toContain("OK");
  });

  it("stores and executes a 3-line BASIC program", () => {
    const bus = new Bus(ROM_DATA);
    const cpu = new CPU6502(bus);
    bootBasic(cpu, bus);

    bus.enqueueInput('10 FOR I=1 TO 3\r20 PRINT "LINHA";I\r30 NEXT I\rRUN\r');
    const out = runUntilWait(cpu, bus, 1_000_000);

    expect(out).toContain("LINHA 1");
    expect(out).toContain("LINHA 2");
    expect(out).toContain("LINHA 3");
    expect(out).toContain("OK");
  });

  it("halts cleanly at cycle budget on an infinite loop", () => {
    const bus = new Bus(ROM_DATA);
    const cpu = new CPU6502(bus);
    bootBasic(cpu, bus);

    bus.enqueueInput("10 GOTO 10\rRUN\r");
    runUntilWait(cpu, bus, 100_000);

    expect(bus.waitingForInput).toBe(false);
  });
});
