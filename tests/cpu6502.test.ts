import { describe, expect, it } from "vitest";
import {
  Bus,
  IO_INCH,
  IO_OUTCH,
  IO_STATUS,
  ROM_BASE,
  ROM_SIZE,
} from "../src/bus";
import {
  CPU6502,
  FLAG_C,
  FLAG_D,
  FLAG_N,
  FLAG_V,
  FLAG_Z,
} from "../src/cpu6502";

function makeTestROM(program: number[], startAddr = ROM_BASE): Uint8Array {
  const rom = new Uint8Array(ROM_SIZE).fill(0xea); // NOP fill
  const offset = startAddr - ROM_BASE;
  for (let i = 0; i < program.length; i++) {
    rom[offset + i] = program[i]!;
  }
  // RESET vector at $FFFC/$FFFD
  rom[0x27fc] = startAddr & 0xff;
  rom[0x27fd] = (startAddr >> 8) & 0xff;
  return rom;
}

describe("CPU6502 & Bus", () => {
  it("implements exactly 151 official 6502 opcodes", () => {
    expect(CPU6502.getOfficialOpcodeCount()).toBe(151);
  });

  it("executes LDA/STA across addressing modes", () => {
    // LDA #$42; STA $10; LDX #$05; LDA #$99; STA $10,X; LDA $15; STA $0200
    const rom = makeTestROM([
      0xa9, 0x42,       // LDA #$42
      0x85, 0x10,       // STA $10
      0xa2, 0x05,       // LDX #$05
      0xa9, 0x99,       // LDA #$99
      0x95, 0x10,       // STA $10,X
      0xa5, 0x15,       // LDA $15
      0x8d, 0x00, 0x02, // STA $0200
    ]);
    const bus = new Bus(rom);
    const cpu = new CPU6502(bus);
    cpu.reset();

    for (let i = 0; i < 7; i++) cpu.step();

    expect(bus.read(0x0010)).toBe(0x42);
    expect(bus.read(0x0015)).toBe(0x99);
    expect(bus.read(0x0200)).toBe(0x99);
    expect(cpu.a).toBe(0x99);
  });

  it("reproduces the 6502 JMP ($xxFF) page-boundary wrap-around bug", () => {
    const rom = makeTestROM([
      0x6c, 0xff, 0x02, // JMP ($02FF)
    ]);
    const bus = new Bus(rom);
    // Low byte at $02FF = $34, High byte wraps to $0200 = $12 (not $0300)
    bus.write(0x02ff, 0x34);
    bus.write(0x0200, 0x12);
    bus.write(0x0300, 0x99);

    const cpu = new CPU6502(bus);
    cpu.reset();
    cpu.step();

    expect(cpu.pc).toBe(0x1234);
  });

  it("fetches the JSR target high byte only after pushing the return address", () => {
    // Tom Harte ProcessorTests case "20 55 13": with SP = $7D the return
    // address pushes land on $017D/$017C, overwriting the JSR operand itself.
    // The real chip fetches the target high byte after the pushes, so it
    // jumps to $0155 (high byte $01 as pushed), not to the operand's $1355.
    const rom = new Uint8Array(ROM_SIZE).fill(0xea);
    rom[0x27fc] = 0x7b; // RESET vector -> $017B
    rom[0x27fd] = 0x01;
    const bus = new Bus(rom);
    bus.write(0x017b, 0x20); // JSR
    bus.write(0x017c, 0x55); // target low byte
    bus.write(0x017d, 0x13); // target high byte

    const cpu = new CPU6502(bus);
    cpu.reset();
    cpu.sp = 0x7d;
    cpu.step();

    expect(cpu.pc).toBe(0x0155);
    expect(cpu.sp).toBe(0x7b);
    expect(bus.read(0x017d)).toBe(0x01); // pushed PCH overwrote the operand
    expect(bus.read(0x017c)).toBe(0x7d); // pushed PCL overwrote the low byte
  });

  it("handles stack operations (PHA/PLA/JSR/RTS)", () => {
    // $D800: JSR $D806; STA $20; NOP
    // $D806: LDA #$77; PHA; LDA #$00; PLA; RTS
    const rom = makeTestROM([
      0x20, 0x06, 0xd8, // JSR $D806
      0x85, 0x20,       // STA $20
      0xea,             // NOP
      0xa9, 0x77,       // LDA #$77
      0x48,             // PHA
      0xa9, 0x00,       // LDA #$00
      0x68,             // PLA
      0x60,             // RTS
    ]);
    const bus = new Bus(rom);
    const cpu = new CPU6502(bus);
    cpu.reset();

    for (let i = 0; i < 7; i++) cpu.step();

    expect(bus.read(0x0020)).toBe(0x77);
    expect(cpu.sp).toBe(0xfd);
  });

  it("computes binary ADC and SBC with Carry, Overflow, Zero, and Negative flags", () => {
    // Test 0x50 + 0x50 = 0xA0 (V=1, C=0, N=1)
    // Then SEC; LDA #$50; SBC #$B0 -> 0x50 - 0xB0 = 0xA0 (C=0, V=1)
    const rom = makeTestROM([
      0x18,       // CLC
      0xa9, 0x50, // LDA #$50
      0x69, 0x50, // ADC #$50
      0x38,       // SEC
      0xa9, 0x50, // LDA #$50
      0xe9, 0xb0, // SBC #$B0
    ]);
    const bus = new Bus(rom);
    const cpu = new CPU6502(bus);
    cpu.reset();

    for (let i = 0; i < 3; i++) cpu.step();
    expect(cpu.a).toBe(0xa0);
    expect(cpu.getFlag(FLAG_V)).toBe(true);
    expect(cpu.getFlag(FLAG_C)).toBe(false);
    expect(cpu.getFlag(FLAG_N)).toBe(true);
    expect(cpu.getFlag(FLAG_Z)).toBe(false);

    for (let i = 0; i < 3; i++) cpu.step();
    expect(cpu.a).toBe(0xa0);
    expect(cpu.getFlag(FLAG_V)).toBe(true);
    expect(cpu.getFlag(FLAG_C)).toBe(false);
  });

  it("computes BCD (Decimal Mode) ADC and SBC accurately", () => {
    // 28 + 34 = 62 (BCD)
    // 50 - 15 = 35 (BCD)
    const rom = makeTestROM([
      0xf8,       // SED
      0x18,       // CLC
      0xa9, 0x28, // LDA #$28
      0x69, 0x34, // ADC #$34 -> 0x62
      0x38,       // SEC
      0xa9, 0x50, // LDA #$50
      0xe9, 0x15, // SBC #$15 -> 0x35
      0xd8,       // CLD
    ]);
    const bus = new Bus(rom);
    const cpu = new CPU6502(bus);
    cpu.reset();

    for (let i = 0; i < 4; i++) cpu.step();
    expect(cpu.a).toBe(0x62);
    expect(cpu.getFlag(FLAG_D)).toBe(true);
    expect(cpu.getFlag(FLAG_C)).toBe(false);

    for (let i = 0; i < 4; i++) cpu.step();
    expect(cpu.a).toBe(0x35);
    expect(cpu.getFlag(FLAG_D)).toBe(false);
    expect(cpu.getFlag(FLAG_C)).toBe(true);
  });

  it("handles Memory-Mapped I/O (OUTCH, INCH, STATUS) and smart halt on empty queue", () => {
    // $D800: LDA $FF01 (INCH); STA $FF00 (OUTCH); LDA $FF02 (STATUS); STA $30
    const rom = makeTestROM([
      0xad, IO_INCH & 0xff, IO_INCH >> 8,     // LDA $FF01
      0x8d, IO_OUTCH & 0xff, IO_OUTCH >> 8,   // STA $FF00
      0xad, IO_STATUS & 0xff, IO_STATUS >> 8, // LDA $FF02
      0x85, 0x30,                             // STA $30
    ]);
    const bus = new Bus(rom);
    const cpu = new CPU6502(bus);
    cpu.reset();

    // First attempt with empty inputQueue -> halts and rolls back PC to $D800
    const c1 = cpu.step();
    expect(c1).toBe(0);
    expect(bus.waitingForInput).toBe(true);
    expect(cpu.pc).toBe(ROM_BASE);

    // Enqueue "AB" and resume
    bus.enqueueInput("AB");
    expect(bus.waitingForInput).toBe(false);

    cpu.step(); // LDA $D001 -> 'A'
    cpu.step(); // STA $D000 -> writes 'A'
    cpu.step(); // LDA $D002 -> bit 0 set (0x01) since 'B' is still queued
    cpu.step(); // STA $30

    expect(bus.drainOutput()).toBe("A");
    expect(bus.read(0x0030)).toBe(0x01);
  });

  it("serializes and deserializes CPU state cleanly", () => {
    const rom = makeTestROM([0xa9, 0x55, 0xa2, 0x11, 0xa0, 0x22]);
    const bus = new Bus(rom);
    const cpu1 = new CPU6502(bus);
    cpu1.reset();
    cpu1.step();
    cpu1.step();
    cpu1.step();

    const saved = cpu1.serializeState();
    const cpu2 = new CPU6502(bus);
    cpu2.deserializeState(saved);

    expect(cpu2.serializeState()).toEqual(saved);
  });

  it("supports configurable RAM sizes from 8 KB to 54 KB with open-bus above RAM", () => {
    const rom = makeTestROM([]);
    const bus32 = new Bus(rom, 32);
    bus32.write(0x8000, 0x42);
    expect(bus32.read(0x8000)).toBe(0xff);

    const bus54 = new Bus(rom, 54);
    bus54.write(0xd7ff, 0x42);
    expect(bus54.read(0xd7ff)).toBe(0x42);
    expect(bus54.getMemoryKb()).toBe(54);

    expect(() => new Bus(rom, 55)).toThrow();
    expect(() => new Bus(rom, 7)).toThrow();
  });
});
