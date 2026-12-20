import { Bus } from "./bus";

export const FLAG_C = 0x01; // Carry
export const FLAG_Z = 0x02; // Zero
export const FLAG_I = 0x04; // Interrupt Disable
export const FLAG_D = 0x08; // Decimal Mode
export const FLAG_B = 0x10; // Break Command
export const FLAG_U = 0x20; // Unused (always 1)
export const FLAG_V = 0x40; // Overflow
export const FLAG_N = 0x80; // Negative

export type AddrMode =
  | "IMP"
  | "ACC"
  | "IMM"
  | "ZP"
  | "ZPX"
  | "ZPY"
  | "ABS"
  | "ABSX"
  | "ABSY"
  | "IND"
  | "INDX"
  | "INDY"
  | "REL";

export interface CPUState {
  a: number;
  x: number;
  y: number;
  sp: number;
  pc: number;
  p: number;
  cycles: number;
}

interface OpcodeEntry {
  mnemonic: string;
  mode: AddrMode;
  cycles: number;
  exec: (cpu: CPU6502, addr: number, pageCrossed: boolean) => number;
}

export class CPU6502 {
  public a = 0;
  public x = 0;
  public y = 0;
  public sp = 0xfd;
  public pc = 0x0000;
  public p: number = FLAG_U | FLAG_I;
  public cycles = 0;

  private readonly bus: Bus;

  constructor(bus: Bus) {
    this.bus = bus;
  }

  public reset(): void {
    this.a = 0;
    this.x = 0;
    this.y = 0;
    this.sp = 0xfd;
    this.p = FLAG_U | FLAG_I;
    this.cycles = 7;
    this.pc = this.read16(0xfffc);
  }

  public nmi(): void {
    this.push16(this.pc);
    this.push((this.p & ~FLAG_B) | FLAG_U);
    this.setFlag(FLAG_I, true);
    this.pc = this.read16(0xfffa);
    this.cycles += 7;
  }

  public irq(): void {
    if (this.getFlag(FLAG_I)) return;
    this.push16(this.pc);
    this.push((this.p & ~FLAG_B) | FLAG_U);
    this.setFlag(FLAG_I, true);
    this.pc = this.read16(0xfffe);
    this.cycles += 7;
  }

  public serializeState(): CPUState {
    return {
      a: this.a,
      x: this.x,
      y: this.y,
      sp: this.sp,
      pc: this.pc,
      p: this.p,
      cycles: this.cycles,
    };
  }

  public deserializeState(state: CPUState): void {
    this.a = state.a & 0xff;
    this.x = state.x & 0xff;
    this.y = state.y & 0xff;
    this.sp = state.sp & 0xff;
    this.pc = state.pc & 0xffff;
    this.p = (state.p & 0xff) | FLAG_U;
    this.cycles = state.cycles;
  }

  /**
   * Execute a single 6502 instruction and return the number of cycles consumed.
   * If the instruction reads from `IO_INCH` ($D001) while `inputQueue` is empty,
   * `bus.waitingForInput` becomes `true`, CPU state is rolled back to before
   * the instruction, and `0` is returned so the instruction can resume cleanly
   * once input arrives.
   */
  public step(): number {
    const prevPC = this.pc;
    const prevA = this.a;
    const prevX = this.x;
    const prevY = this.y;
    const prevSP = this.sp;
    const prevP = this.p;

    const opcode = this.fetchByte();
    const entry = OPCODE_TABLE[opcode];

    if (!entry) {
      throw new Error(
        `Illegal/unimplemented 6502 opcode 0x${opcode.toString(16).padStart(2, "0")} at PC=0x${prevPC.toString(16).padStart(4, "0")}`
      );
    }

    const { addr, pageCrossed } = this.resolveAddress(entry.mode);
    const extraCycles = entry.exec(this, addr, pageCrossed);

    if (this.bus.waitingForInput) {
      this.pc = prevPC;
      this.a = prevA;
      this.x = prevX;
      this.y = prevY;
      this.sp = prevSP;
      this.p = prevP;
      return 0;
    }

    const totalCycles = entry.cycles + extraCycles;
    this.cycles += totalCycles;
    return totalCycles;
  }

  public static getOfficialOpcodeCount(): number {
    let count = 0;
    for (let i = 0; i < 256; i++) {
      if (OPCODE_TABLE[i] !== undefined) count++;
    }
    return count;
  }

  public static isOfficialOpcode(opcode: number): boolean {
    return OPCODE_TABLE[opcode & 0xff] !== undefined;
  }

  // ---- Memory & Stack Helpers ----

  public read(addr: number): number {
    return this.bus.read(addr & 0xffff);
  }

  public write(addr: number, val: number): void {
    this.bus.write(addr & 0xffff, val & 0xff);
  }

  public read16(addr: number): number {
    const lo = this.read(addr);
    const hi = this.read((addr + 1) & 0xffff);
    return (hi << 8) | lo;
  }

  private fetchByte(): number {
    const b = this.read(this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return b;
  }

  private fetchWord(): number {
    const lo = this.fetchByte();
    const hi = this.fetchByte();
    return (hi << 8) | lo;
  }

  public push(val: number): void {
    this.write(0x0100 | this.sp, val & 0xff);
    this.sp = (this.sp - 1) & 0xff;
  }

  public pop(): number {
    this.sp = (this.sp + 1) & 0xff;
    return this.read(0x0100 | this.sp);
  }

  public push16(val: number): void {
    this.push((val >> 8) & 0xff);
    this.push(val & 0xff);
  }

  public pop16(): number {
    const lo = this.pop();
    const hi = this.pop();
    return (hi << 8) | lo;
  }

  /**
   * JSR with the authentic hardware fetch order. On the real NMOS 6502 the
   * target's high byte is fetched only AFTER the return address has been
   * pushed (cycles: ADL fetch, dummy stack read, push PCH, push PCL, ADH
   * fetch). If the stack overlaps the JSR instruction itself, the pushes
   * overwrite the operand and the CPU jumps to the corrupted target —
   * resolving the full 16-bit address up front would hide that behaviour
   * (Tom Harte ProcessorTests case "20 55 13").
   */
  public execJsr(): number {
    const lo = this.fetchByte();
    this.push16(this.pc); // return address = address of the high-byte operand
    const hi = this.read(this.pc);
    this.pc = ((hi << 8) | lo) & 0xffff;
    return 0;
  }

  // ---- Flag Helpers ----

  public getFlag(flag: number): boolean {
    return (this.p & flag) !== 0;
  }

  public setFlag(flag: number, cond: boolean): void {
    if (cond) {
      this.p |= flag;
    } else {
      this.p &= ~flag;
    }
  }

  public setZN(val: number): number {
    const v = val & 0xff;
    this.setFlag(FLAG_Z, v === 0);
    this.setFlag(FLAG_N, (v & 0x80) !== 0);
    return v;
  }

  // ---- Addressing Modes ----

  private resolveAddress(mode: AddrMode): { addr: number; pageCrossed: boolean } {
    switch (mode) {
      case "IMP":
      case "ACC":
        return { addr: 0, pageCrossed: false };

      case "IMM": {
        const addr = this.pc;
        this.pc = (this.pc + 1) & 0xffff;
        return { addr, pageCrossed: false };
      }

      case "ZP":
        return { addr: this.fetchByte(), pageCrossed: false };

      case "ZPX":
        return { addr: (this.fetchByte() + this.x) & 0xff, pageCrossed: false };

      case "ZPY":
        return { addr: (this.fetchByte() + this.y) & 0xff, pageCrossed: false };

      case "ABS":
        return { addr: this.fetchWord(), pageCrossed: false };

      case "ABSX": {
        const base = this.fetchWord();
        const addr = (base + this.x) & 0xffff;
        return { addr, pageCrossed: (base & 0xff00) !== (addr & 0xff00) };
      }

      case "ABSY": {
        const base = this.fetchWord();
        const addr = (base + this.y) & 0xffff;
        return { addr, pageCrossed: (base & 0xff00) !== (addr & 0xff00) };
      }

      case "IND": {
        // Authentic MOS 6502 page-boundary wrap-around bug on JMP ($xxFF)
        const ptr = this.fetchWord();
        const lo = this.read(ptr);
        const hiAddr = (ptr & 0xff00) | ((ptr + 1) & 0x00ff);
        const hi = this.read(hiAddr);
        return { addr: (hi << 8) | lo, pageCrossed: false };
      }

      case "INDX": {
        const zp = (this.fetchByte() + this.x) & 0xff;
        const lo = this.read(zp);
        const hi = this.read((zp + 1) & 0xff);
        return { addr: (hi << 8) | lo, pageCrossed: false };
      }

      case "INDY": {
        const zp = this.fetchByte();
        const lo = this.read(zp);
        const hi = this.read((zp + 1) & 0xff);
        const base = (hi << 8) | lo;
        const addr = (base + this.y) & 0xffff;
        return { addr, pageCrossed: (base & 0xff00) !== (addr & 0xff00) };
      }

      case "REL": {
        const offset = this.fetchByte();
        const signed = offset < 0x80 ? offset : offset - 0x100;
        const addr = (this.pc + signed) & 0xffff;
        return { addr, pageCrossed: (this.pc & 0xff00) !== (addr & 0xff00) };
      }
    }
  }

  // ---- Arithmetic & Branch Helpers ----

  public adc(val: number): void {
    const carry = this.getFlag(FLAG_C) ? 1 : 0;

    if (this.getFlag(FLAG_D)) {
      let lo = (this.a & 0x0f) + (val & 0x0f) + carry;
      if (lo > 9) lo += 6;
      let hi = (this.a >> 4) + (val >> 4) + (lo > 0x0f ? 1 : 0);

      const binSum = this.a + val + carry;
      this.setFlag(FLAG_Z, (binSum & 0xff) === 0);
      this.setFlag(FLAG_N, (((hi << 4) | (lo & 0x0f)) & 0x80) !== 0);
      this.setFlag(FLAG_V, (~(this.a ^ val) & (this.a ^ (hi << 4)) & 0x80) !== 0);

      if (hi > 9) hi += 6;
      this.setFlag(FLAG_C, hi > 0x0f);
      this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const sum = this.a + val + carry;
      this.setFlag(FLAG_C, sum > 0xff);
      this.setFlag(FLAG_V, (~(this.a ^ val) & (this.a ^ sum) & 0x80) !== 0);
      this.a = this.setZN(sum);
    }
  }

  public sbc(val: number): void {
    const borrow = this.getFlag(FLAG_C) ? 0 : 1;

    if (this.getFlag(FLAG_D)) {
      const binDiff = this.a - val - borrow;
      let lo = (this.a & 0x0f) - (val & 0x0f) - borrow;
      if (lo < 0) lo = ((lo - 6) & 0x0f) - 0x10;
      let hi = (this.a >> 4) - (val >> 4) - (lo < 0 ? 1 : 0);
      if (hi < 0) hi -= 6;

      this.setFlag(FLAG_C, binDiff >= 0);
      this.setFlag(FLAG_Z, (binDiff & 0xff) === 0);
      this.setFlag(FLAG_N, (binDiff & 0x80) !== 0);
      this.setFlag(FLAG_V, ((this.a ^ val) & (this.a ^ binDiff) & 0x80) !== 0);
      this.a = ((hi << 4) | (lo & 0x0f)) & 0xff;
    } else {
      const inv = val ^ 0xff;
      const carry = this.getFlag(FLAG_C) ? 1 : 0;
      const sum = this.a + inv + carry;
      this.setFlag(FLAG_C, sum > 0xff);
      this.setFlag(FLAG_V, (~(this.a ^ inv) & (this.a ^ sum) & 0x80) !== 0);
      this.a = this.setZN(sum);
    }
  }

  public cmp(reg: number, val: number): void {
    const diff = reg - val;
    this.setFlag(FLAG_C, reg >= val);
    this.setZN(diff);
  }

  public branch(cond: boolean, addr: number, pageCrossed: boolean): number {
    if (!cond) return 0;
    this.pc = addr;
    return pageCrossed ? 2 : 1;
  }
}

// ---- Official 151-Opcode Dispatch Table ----

const OPCODE_TABLE: Array<OpcodeEntry | undefined> = new Array(256).fill(undefined);

function op(
  code: number,
  mnemonic: string,
  mode: AddrMode,
  cycles: number,
  exec: (cpu: CPU6502, addr: number, pageCrossed: boolean) => number
): void {
  OPCODE_TABLE[code] = { mnemonic, mode, cycles, exec };
}

// Load / Store
op(0xa9, "LDA", "IMM", 2, (c, a) => { c.a = c.setZN(c.read(a)); return 0; });
op(0xa5, "LDA", "ZP", 3, (c, a) => { c.a = c.setZN(c.read(a)); return 0; });
op(0xb5, "LDA", "ZPX", 4, (c, a) => { c.a = c.setZN(c.read(a)); return 0; });
op(0xad, "LDA", "ABS", 4, (c, a) => { c.a = c.setZN(c.read(a)); return 0; });
op(0xbd, "LDA", "ABSX", 4, (c, a, p) => { c.a = c.setZN(c.read(a)); return p ? 1 : 0; });
op(0xb9, "LDA", "ABSY", 4, (c, a, p) => { c.a = c.setZN(c.read(a)); return p ? 1 : 0; });
op(0xa1, "LDA", "INDX", 6, (c, a) => { c.a = c.setZN(c.read(a)); return 0; });
op(0xb1, "LDA", "INDY", 5, (c, a, p) => { c.a = c.setZN(c.read(a)); return p ? 1 : 0; });

op(0xa2, "LDX", "IMM", 2, (c, a) => { c.x = c.setZN(c.read(a)); return 0; });
op(0xa6, "LDX", "ZP", 3, (c, a) => { c.x = c.setZN(c.read(a)); return 0; });
op(0xb6, "LDX", "ZPY", 4, (c, a) => { c.x = c.setZN(c.read(a)); return 0; });
op(0xae, "LDX", "ABS", 4, (c, a) => { c.x = c.setZN(c.read(a)); return 0; });
op(0xbe, "LDX", "ABSY", 4, (c, a, p) => { c.x = c.setZN(c.read(a)); return p ? 1 : 0; });

op(0xa0, "LDY", "IMM", 2, (c, a) => { c.y = c.setZN(c.read(a)); return 0; });
op(0xa4, "LDY", "ZP", 3, (c, a) => { c.y = c.setZN(c.read(a)); return 0; });
op(0xb4, "LDY", "ZPX", 4, (c, a) => { c.y = c.setZN(c.read(a)); return 0; });
op(0xac, "LDY", "ABS", 4, (c, a) => { c.y = c.setZN(c.read(a)); return 0; });
op(0xbc, "LDY", "ABSX", 4, (c, a, p) => { c.y = c.setZN(c.read(a)); return p ? 1 : 0; });

op(0x85, "STA", "ZP", 3, (c, a) => { c.write(a, c.a); return 0; });
op(0x95, "STA", "ZPX", 4, (c, a) => { c.write(a, c.a); return 0; });
op(0x8d, "STA", "ABS", 4, (c, a) => { c.write(a, c.a); return 0; });
op(0x9d, "STA", "ABSX", 5, (c, a) => { c.write(a, c.a); return 0; });
op(0x99, "STA", "ABSY", 5, (c, a) => { c.write(a, c.a); return 0; });
op(0x81, "STA", "INDX", 6, (c, a) => { c.write(a, c.a); return 0; });
op(0x91, "STA", "INDY", 6, (c, a) => { c.write(a, c.a); return 0; });

op(0x86, "STX", "ZP", 3, (c, a) => { c.write(a, c.x); return 0; });
op(0x96, "STX", "ZPY", 4, (c, a) => { c.write(a, c.x); return 0; });
op(0x8e, "STX", "ABS", 4, (c, a) => { c.write(a, c.x); return 0; });

op(0x84, "STY", "ZP", 3, (c, a) => { c.write(a, c.y); return 0; });
op(0x94, "STY", "ZPX", 4, (c, a) => { c.write(a, c.y); return 0; });
op(0x8c, "STY", "ABS", 4, (c, a) => { c.write(a, c.y); return 0; });

// Register Transfers
op(0xaa, "TAX", "IMP", 2, (c) => { c.x = c.setZN(c.a); return 0; });
op(0xa8, "TAY", "IMP", 2, (c) => { c.y = c.setZN(c.a); return 0; });
op(0x8a, "TXA", "IMP", 2, (c) => { c.a = c.setZN(c.x); return 0; });
op(0x98, "TYA", "IMP", 2, (c) => { c.a = c.setZN(c.y); return 0; });
op(0xba, "TSX", "IMP", 2, (c) => { c.x = c.setZN(c.sp); return 0; });
op(0x9a, "TXS", "IMP", 2, (c) => { c.sp = c.x; return 0; });

// Stack
op(0x48, "PHA", "IMP", 3, (c) => { c.push(c.a); return 0; });
op(0x68, "PLA", "IMP", 4, (c) => { c.a = c.setZN(c.pop()); return 0; });
op(0x08, "PHP", "IMP", 3, (c) => { c.push(c.p | FLAG_B | FLAG_U); return 0; });
op(0x28, "PLP", "IMP", 4, (c) => { c.p = (c.pop() & ~FLAG_B) | FLAG_U; return 0; });

// Logical
op(0x29, "AND", "IMM", 2, (c, a) => { c.a = c.setZN(c.a & c.read(a)); return 0; });
op(0x25, "AND", "ZP", 3, (c, a) => { c.a = c.setZN(c.a & c.read(a)); return 0; });
op(0x35, "AND", "ZPX", 4, (c, a) => { c.a = c.setZN(c.a & c.read(a)); return 0; });
op(0x2d, "AND", "ABS", 4, (c, a) => { c.a = c.setZN(c.a & c.read(a)); return 0; });
op(0x3d, "AND", "ABSX", 4, (c, a, p) => { c.a = c.setZN(c.a & c.read(a)); return p ? 1 : 0; });
op(0x39, "AND", "ABSY", 4, (c, a, p) => { c.a = c.setZN(c.a & c.read(a)); return p ? 1 : 0; });
op(0x21, "AND", "INDX", 6, (c, a) => { c.a = c.setZN(c.a & c.read(a)); return 0; });
op(0x31, "AND", "INDY", 5, (c, a, p) => { c.a = c.setZN(c.a & c.read(a)); return p ? 1 : 0; });

op(0x49, "EOR", "IMM", 2, (c, a) => { c.a = c.setZN(c.a ^ c.read(a)); return 0; });
op(0x45, "EOR", "ZP", 3, (c, a) => { c.a = c.setZN(c.a ^ c.read(a)); return 0; });
op(0x55, "EOR", "ZPX", 4, (c, a) => { c.a = c.setZN(c.a ^ c.read(a)); return 0; });
op(0x4d, "EOR", "ABS", 4, (c, a) => { c.a = c.setZN(c.a ^ c.read(a)); return 0; });
op(0x5d, "EOR", "ABSX", 4, (c, a, p) => { c.a = c.setZN(c.a ^ c.read(a)); return p ? 1 : 0; });
op(0x59, "EOR", "ABSY", 4, (c, a, p) => { c.a = c.setZN(c.a ^ c.read(a)); return p ? 1 : 0; });
op(0x41, "EOR", "INDX", 6, (c, a) => { c.a = c.setZN(c.a ^ c.read(a)); return 0; });
op(0x51, "EOR", "INDY", 5, (c, a, p) => { c.a = c.setZN(c.a ^ c.read(a)); return p ? 1 : 0; });

op(0x09, "ORA", "IMM", 2, (c, a) => { c.a = c.setZN(c.a | c.read(a)); return 0; });
op(0x05, "ORA", "ZP", 3, (c, a) => { c.a = c.setZN(c.a | c.read(a)); return 0; });
op(0x15, "ORA", "ZPX", 4, (c, a) => { c.a = c.setZN(c.a | c.read(a)); return 0; });
op(0x0d, "ORA", "ABS", 4, (c, a) => { c.a = c.setZN(c.a | c.read(a)); return 0; });
op(0x1d, "ORA", "ABSX", 4, (c, a, p) => { c.a = c.setZN(c.a | c.read(a)); return p ? 1 : 0; });
op(0x19, "ORA", "ABSY", 4, (c, a, p) => { c.a = c.setZN(c.a | c.read(a)); return p ? 1 : 0; });
op(0x01, "ORA", "INDX", 6, (c, a) => { c.a = c.setZN(c.a | c.read(a)); return 0; });
op(0x11, "ORA", "INDY", 5, (c, a, p) => { c.a = c.setZN(c.a | c.read(a)); return p ? 1 : 0; });

const bitTest = (c: CPU6502, a: number): number => {
  const val = c.read(a);
  c.setFlag(FLAG_Z, (c.a & val) === 0);
  c.setFlag(FLAG_N, (val & 0x80) !== 0);
  c.setFlag(FLAG_V, (val & 0x40) !== 0);
  return 0;
};
op(0x24, "BIT", "ZP", 3, bitTest);
op(0x2c, "BIT", "ABS", 4, bitTest);

// Arithmetic
op(0x69, "ADC", "IMM", 2, (c, a) => { c.adc(c.read(a)); return 0; });
op(0x65, "ADC", "ZP", 3, (c, a) => { c.adc(c.read(a)); return 0; });
op(0x75, "ADC", "ZPX", 4, (c, a) => { c.adc(c.read(a)); return 0; });
op(0x6d, "ADC", "ABS", 4, (c, a) => { c.adc(c.read(a)); return 0; });
op(0x7d, "ADC", "ABSX", 4, (c, a, p) => { c.adc(c.read(a)); return p ? 1 : 0; });
op(0x79, "ADC", "ABSY", 4, (c, a, p) => { c.adc(c.read(a)); return p ? 1 : 0; });
op(0x61, "ADC", "INDX", 6, (c, a) => { c.adc(c.read(a)); return 0; });
op(0x71, "ADC", "INDY", 5, (c, a, p) => { c.adc(c.read(a)); return p ? 1 : 0; });

op(0xe9, "SBC", "IMM", 2, (c, a) => { c.sbc(c.read(a)); return 0; });
op(0xe5, "SBC", "ZP", 3, (c, a) => { c.sbc(c.read(a)); return 0; });
op(0xf5, "SBC", "ZPX", 4, (c, a) => { c.sbc(c.read(a)); return 0; });
op(0xed, "SBC", "ABS", 4, (c, a) => { c.sbc(c.read(a)); return 0; });
op(0xfd, "SBC", "ABSX", 4, (c, a, p) => { c.sbc(c.read(a)); return p ? 1 : 0; });
op(0xf9, "SBC", "ABSY", 4, (c, a, p) => { c.sbc(c.read(a)); return p ? 1 : 0; });
op(0xe1, "SBC", "INDX", 6, (c, a) => { c.sbc(c.read(a)); return 0; });
op(0xf1, "SBC", "INDY", 5, (c, a, p) => { c.sbc(c.read(a)); return p ? 1 : 0; });

op(0xc9, "CMP", "IMM", 2, (c, a) => { c.cmp(c.a, c.read(a)); return 0; });
op(0xc5, "CMP", "ZP", 3, (c, a) => { c.cmp(c.a, c.read(a)); return 0; });
op(0xd5, "CMP", "ZPX", 4, (c, a) => { c.cmp(c.a, c.read(a)); return 0; });
op(0xcd, "CMP", "ABS", 4, (c, a) => { c.cmp(c.a, c.read(a)); return 0; });
op(0xdd, "CMP", "ABSX", 4, (c, a, p) => { c.cmp(c.a, c.read(a)); return p ? 1 : 0; });
op(0xd9, "CMP", "ABSY", 4, (c, a, p) => { c.cmp(c.a, c.read(a)); return p ? 1 : 0; });
op(0xc1, "CMP", "INDX", 6, (c, a) => { c.cmp(c.a, c.read(a)); return 0; });
op(0xd1, "CMP", "INDY", 5, (c, a, p) => { c.cmp(c.a, c.read(a)); return p ? 1 : 0; });

op(0xe0, "CPX", "IMM", 2, (c, a) => { c.cmp(c.x, c.read(a)); return 0; });
op(0xe4, "CPX", "ZP", 3, (c, a) => { c.cmp(c.x, c.read(a)); return 0; });
op(0xec, "CPX", "ABS", 4, (c, a) => { c.cmp(c.x, c.read(a)); return 0; });

op(0xc0, "CPY", "IMM", 2, (c, a) => { c.cmp(c.y, c.read(a)); return 0; });
op(0xc4, "CPY", "ZP", 3, (c, a) => { c.cmp(c.y, c.read(a)); return 0; });
op(0xcc, "CPY", "ABS", 4, (c, a) => { c.cmp(c.y, c.read(a)); return 0; });

// Increments / Decrements
const incMem = (c: CPU6502, a: number): number => {
  const v = c.setZN((c.read(a) + 1) & 0xff);
  c.write(a, v);
  return 0;
};
op(0xe6, "INC", "ZP", 5, incMem);
op(0xf6, "INC", "ZPX", 6, incMem);
op(0xee, "INC", "ABS", 6, incMem);
op(0xfe, "INC", "ABSX", 7, incMem);
op(0xe8, "INX", "IMP", 2, (c) => { c.x = c.setZN((c.x + 1) & 0xff); return 0; });
op(0xc8, "INY", "IMP", 2, (c) => { c.y = c.setZN((c.y + 1) & 0xff); return 0; });

const decMem = (c: CPU6502, a: number): number => {
  const v = c.setZN((c.read(a) - 1) & 0xff);
  c.write(a, v);
  return 0;
};
op(0xc6, "DEC", "ZP", 5, decMem);
op(0xd6, "DEC", "ZPX", 6, decMem);
op(0xce, "DEC", "ABS", 6, decMem);
op(0xde, "DEC", "ABSX", 7, decMem);
op(0xca, "DEX", "IMP", 2, (c) => { c.x = c.setZN((c.x - 1) & 0xff); return 0; });
op(0x88, "DEY", "IMP", 2, (c) => { c.y = c.setZN((c.y - 1) & 0xff); return 0; });

// Shifts & Rotates
const aslVal = (c: CPU6502, v: number): number => {
  c.setFlag(FLAG_C, (v & 0x80) !== 0);
  return c.setZN((v << 1) & 0xff);
};
op(0x0a, "ASL", "ACC", 2, (c) => { c.a = aslVal(c, c.a); return 0; });
op(0x06, "ASL", "ZP", 5, (c, a) => { c.write(a, aslVal(c, c.read(a))); return 0; });
op(0x16, "ASL", "ZPX", 6, (c, a) => { c.write(a, aslVal(c, c.read(a))); return 0; });
op(0x0e, "ASL", "ABS", 6, (c, a) => { c.write(a, aslVal(c, c.read(a))); return 0; });
op(0x1e, "ASL", "ABSX", 7, (c, a) => { c.write(a, aslVal(c, c.read(a))); return 0; });

const lsrVal = (c: CPU6502, v: number): number => {
  c.setFlag(FLAG_C, (v & 0x01) !== 0);
  return c.setZN(v >> 1);
};
op(0x4a, "LSR", "ACC", 2, (c) => { c.a = lsrVal(c, c.a); return 0; });
op(0x46, "LSR", "ZP", 5, (c, a) => { c.write(a, lsrVal(c, c.read(a))); return 0; });
op(0x56, "LSR", "ZPX", 6, (c, a) => { c.write(a, lsrVal(c, c.read(a))); return 0; });
op(0x4e, "LSR", "ABS", 6, (c, a) => { c.write(a, lsrVal(c, c.read(a))); return 0; });
op(0x5e, "LSR", "ABSX", 7, (c, a) => { c.write(a, lsrVal(c, c.read(a))); return 0; });

const rolVal = (c: CPU6502, v: number): number => {
  const carry = c.getFlag(FLAG_C) ? 1 : 0;
  c.setFlag(FLAG_C, (v & 0x80) !== 0);
  return c.setZN(((v << 1) | carry) & 0xff);
};
op(0x2a, "ROL", "ACC", 2, (c) => { c.a = rolVal(c, c.a); return 0; });
op(0x26, "ROL", "ZP", 5, (c, a) => { c.write(a, rolVal(c, c.read(a))); return 0; });
op(0x36, "ROL", "ZPX", 6, (c, a) => { c.write(a, rolVal(c, c.read(a))); return 0; });
op(0x2e, "ROL", "ABS", 6, (c, a) => { c.write(a, rolVal(c, c.read(a))); return 0; });
op(0x3e, "ROL", "ABSX", 7, (c, a) => { c.write(a, rolVal(c, c.read(a))); return 0; });

const rorVal = (c: CPU6502, v: number): number => {
  const carry = c.getFlag(FLAG_C) ? 0x80 : 0;
  c.setFlag(FLAG_C, (v & 0x01) !== 0);
  return c.setZN((v >> 1) | carry);
};
op(0x6a, "ROR", "ACC", 2, (c) => { c.a = rorVal(c, c.a); return 0; });
op(0x66, "ROR", "ZP", 5, (c, a) => { c.write(a, rorVal(c, c.read(a))); return 0; });
op(0x76, "ROR", "ZPX", 6, (c, a) => { c.write(a, rorVal(c, c.read(a))); return 0; });
op(0x6e, "ROR", "ABS", 6, (c, a) => { c.write(a, rorVal(c, c.read(a))); return 0; });
op(0x7e, "ROR", "ABSX", 7, (c, a) => { c.write(a, rorVal(c, c.read(a))); return 0; });

// Jumps & Subroutines
op(0x4c, "JMP", "ABS", 3, (c, a) => { c.pc = a; return 0; });
op(0x6c, "JMP", "IND", 5, (c, a) => { c.pc = a; return 0; });
op(0x20, "JSR", "IMP", 6, (c) => c.execJsr());
op(0x60, "RTS", "IMP", 6, (c) => { c.pc = (c.pop16() + 1) & 0xffff; return 0; });
op(0x40, "RTI", "IMP", 6, (c) => { c.p = (c.pop() & ~FLAG_B) | FLAG_U; c.pc = c.pop16(); return 0; });

// Branches
op(0x90, "BCC", "REL", 2, (c, a, p) => c.branch(!c.getFlag(FLAG_C), a, p));
op(0xb0, "BCS", "REL", 2, (c, a, p) => c.branch(c.getFlag(FLAG_C), a, p));
op(0xf0, "BEQ", "REL", 2, (c, a, p) => c.branch(c.getFlag(FLAG_Z), a, p));
op(0xd0, "BNE", "REL", 2, (c, a, p) => c.branch(!c.getFlag(FLAG_Z), a, p));
op(0x30, "BMI", "REL", 2, (c, a, p) => c.branch(c.getFlag(FLAG_N), a, p));
op(0x10, "BPL", "REL", 2, (c, a, p) => c.branch(!c.getFlag(FLAG_N), a, p));
op(0x50, "BVC", "REL", 2, (c, a, p) => c.branch(!c.getFlag(FLAG_V), a, p));
op(0x70, "BVS", "REL", 2, (c, a, p) => c.branch(c.getFlag(FLAG_V), a, p));

// Status Flag Changes
op(0x18, "CLC", "IMP", 2, (c) => { c.setFlag(FLAG_C, false); return 0; });
op(0x38, "SEC", "IMP", 2, (c) => { c.setFlag(FLAG_C, true); return 0; });
op(0x58, "CLI", "IMP", 2, (c) => { c.setFlag(FLAG_I, false); return 0; });
op(0x78, "SEI", "IMP", 2, (c) => { c.setFlag(FLAG_I, true); return 0; });
op(0xb8, "CLV", "IMP", 2, (c) => { c.setFlag(FLAG_V, false); return 0; });
op(0xd8, "CLD", "IMP", 2, (c) => { c.setFlag(FLAG_D, false); return 0; });
op(0xf8, "SED", "IMP", 2, (c) => { c.setFlag(FLAG_D, true); return 0; });

// System
op(0x00, "BRK", "IMP", 7, (c) => {
  c.pc = (c.pc + 1) & 0xffff;
  c.push16(c.pc);
  c.push(c.p | FLAG_B | FLAG_U);
  c.setFlag(FLAG_I, true);
  c.pc = c.read16(0xfffe);
  return 0;
});
op(0xea, "NOP", "IMP", 2, () => 0);
