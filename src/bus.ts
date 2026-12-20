/**
 * Memory & I/O Bus for the MOS 6502 Microsoft BASIC emulator.
 *
 * Memory Map (64 KB address space):
 *   0x0000 - (memoryKb*1024 - 1) : Configurable RAM (8 KB - 54 KB, default 32 KB; max $0000-$D7FF)
 *   (gap up to 0xD7FF)           : Open bus (reads 0xFF, writes ignored; stops MS-BASIC RAM probe)
 *   0xD800 - 0xFEFF              : BASIC ROM (read-only)
 *   0xFF00 - 0xFF0F              : Memory-Mapped I/O registers (Worker <-> BASIC boundary)
 *     0xFF00 (OUTCH)        - Write: append ASCII byte to outputBuffer
 *     0xFF01 (INCH)         - Read:  shift ASCII byte from inputQueue; sets waitingForInput if empty
 *     0xFF02 (STATUS)       - Read:  bit 0 = input available (0x01), bit 1 = Ctrl-C/break (0x02)
 *     0xFF03 (FLASH_CMD)    - Write: 1=FILES, 2=SAVE, 3=LOAD, 4=KILL (sets pendingFlashOp)
 *     0xFF04 (FLASH_STATUS) - Read:  last Flash operation status code
 *     0xFF05 (FLASH_NAME)   - Write: null-terminated filename byte stream
 *   0xFF10 - 0xFFFF              : BIOS stubs, monitor jump table ($FFEB-$FFF9), and 6502 vectors ($FFFA-$FFFF)
 */
export const DEFAULT_MEMORY_KB = 32;
export const MIN_MEMORY_KB = 8;
export const MAX_MEMORY_KB = 54;

export const ROM_BASE = 0xd800;
export const ROM_SIZE = 0x2800; // 10 KB ($D800-$FFFF)

export const IO_BASE = 0xff00;
export const IO_END = 0xff0f;

export const IO_OUTCH = 0xff00;
export const IO_INCH = 0xff01;
export const IO_STATUS = 0xff02;
export const IO_FLASH_CMD = 0xff03;
export const IO_FLASH_STATUS = 0xff04;
export const IO_FLASH_NAME = 0xff05;

export type FlashOpType = "FILES" | "SAVE" | "LOAD" | "KILL";

export interface FlashOp {
  op: FlashOpType;
  filename: string;
}

export function validateMemoryKb(memoryKb: number): number {
  if (
    !Number.isInteger(memoryKb) ||
    memoryKb < MIN_MEMORY_KB ||
    memoryKb > MAX_MEMORY_KB
  ) {
    throw new RangeError(
      `memoryKb must be an integer between ${MIN_MEMORY_KB} and ${MAX_MEMORY_KB}, got ${memoryKb}`
    );
  }
  return memoryKb;
}

export class Bus {
  private ram: Uint8Array;
  private readonly rom: Uint8Array;
  private readonly inputQueue: number[] = [];
  private outputBytes: number[] = [];
  private flashNameBytes: number[] = [];
  private breakRequested = false;

  /**
   * Set to `true` when the CPU reads `IO_INCH` ($FF01) while `inputQueue` is empty.
   * The execution loop inspects this flag to halt cleanly and return accumulated output
   * to the Cloudflare Worker client.
   */
  public waitingForInput = false;

  /**
   * Set when BASIC writes to `IO_FLASH_CMD` ($FF03) so the async Worker/DO layer
   * can service D1 Flash operations (`FILES`, `SAVE`, `LOAD`, `KILL`).
   */
  public pendingFlashOp: FlashOp | null = null;
  public flashStatus = 0;

  constructor(romData: Uint8Array, memoryKb = DEFAULT_MEMORY_KB) {
    if (romData.length !== ROM_SIZE) {
      throw new Error(`ROM must be exactly ${ROM_SIZE} bytes, got ${romData.length}`);
    }
    const kb = validateMemoryKb(memoryKb);
    this.ram = new Uint8Array(kb * 1024);
    this.rom = new Uint8Array(romData);
  }

  public getMemoryKb(): number {
    return this.ram.length / 1024;
  }

  public setMemoryKb(memoryKb: number): void {
    const kb = validateMemoryKb(memoryKb);
    this.ram = new Uint8Array(kb * 1024);
  }

  public reset(): void {
    this.ram.fill(0);
    this.inputQueue.length = 0;
    this.outputBytes = [];
    this.flashNameBytes = [];
    this.breakRequested = false;
    this.waitingForInput = false;
    this.pendingFlashOp = null;
    this.flashStatus = 0;
  }

  public read(addr: number): number {
    const address = addr & 0xffff;

    if (address < this.ram.length) {
      return this.ram[address] ?? 0;
    }

    // === I/O BOUNDARY: BASIC -> Worker ===
    if (address >= IO_BASE && address <= IO_END) {
      if (address === IO_INCH) {
        if (this.inputQueue.length === 0) {
          this.waitingForInput = true;
          return 0x00;
        }
        this.waitingForInput = false;
        return this.inputQueue.shift()! & 0xff;
      }

      if (address === IO_STATUS) {
        let status = 0;
        if (this.inputQueue.length > 0) status |= 0x01;
        if (this.breakRequested) status |= 0x02;
        return status;
      }

      if (address === IO_FLASH_STATUS) {
        return this.flashStatus & 0xff;
      }

      return 0x00;
    }

    if (address >= ROM_BASE) {
      return this.rom[address - ROM_BASE] ?? 0xff;
    }

    // Unmapped expansion gap (ram.length .. ROM_BASE - 1): open bus
    return 0xff;
  }

  public write(addr: number, value: number): void {
    const address = addr & 0xffff;
    const byte = value & 0xff;

    if (address < this.ram.length) {
      this.ram[address] = byte;
      return;
    }

    // === I/O BOUNDARY: BASIC -> Worker ===
    if (address >= IO_BASE && address <= IO_END) {
      if (address === IO_OUTCH) {
        // Mask high bit for clean 7-bit ASCII terminal output.
        this.outputBytes.push(byte & 0x7f);
      } else if (address === IO_FLASH_NAME) {
        if (byte !== 0x00) {
          this.flashNameBytes.push(byte & 0x7f);
        }
      } else if (address === IO_FLASH_CMD) {
        const opMap: Record<number, FlashOpType> = {
          1: "FILES",
          2: "SAVE",
          3: "LOAD",
          4: "KILL",
        };
        const op = opMap[byte];
        if (op) {
          const filename = String.fromCharCode(...this.flashNameBytes);
          this.flashNameBytes = [];
          this.pendingFlashOp = { op, filename };
        }
      }
      return;
    }

    // Writes to unmapped gap or ROM ($D800-$FFFF outside $FF00-$FF0F) are silently ignored.
    // MS-BASIC relies on this during cold-start RAM size auto-detection!
  }

  /**
   * Enqueue ASCII characters (e.g. from HTTP POST /exec or WebSocket) into INCH.
   * Normalizes LF ('\n') to CR ('\r') if not already preceded by CR, because
   * Microsoft BASIC 6502 expects 0x0D (CR) as line terminator.
   * Also intercepts Ctrl-C (0x03) as a break signal if queue is empty/running.
   */
  public enqueueInput(text: string): void {
    for (let i = 0; i < text.length; i++) {
      let code = text.charCodeAt(i) & 0x7f;
      if (code === 0x0a) {
        if (i > 0 && text.charCodeAt(i - 1) === 0x0d) {
          continue;
        }
        code = 0x0d;
      }
      if (code === 0x03) {
        this.breakRequested = true;
      }
      this.inputQueue.push(code);
    }
    if (this.inputQueue.length > 0) {
      this.waitingForInput = false;
    }
  }

  public enqueueByte(byte: number): void {
    const b = byte & 0xff;
    if (b === 0x03) {
      this.breakRequested = true;
    }
    this.inputQueue.push(b);
    this.waitingForInput = false;
  }

  public hasPendingInput(): boolean {
    return this.inputQueue.length > 0;
  }

  public peekInputQueue(): number[] {
    return [...this.inputQueue];
  }

  public isBreakRequested(): boolean {
    return this.breakRequested;
  }

  public takeInputQueue(): number[] {
    const copy = [...this.inputQueue];
    this.inputQueue.length = 0;
    return copy;
  }

  public restoreInputQueue(bytes: number[]): void {
    this.inputQueue.push(...bytes);
    if (this.inputQueue.length > 0) {
      this.waitingForInput = false;
    }
  }

  public requestBreak(): void {
    this.breakRequested = true;
  }

  public clearBreak(): void {
    this.breakRequested = false;
  }

  public appendOutput(text: string): void {
    for (let i = 0; i < text.length; i++) {
      this.outputBytes.push(text.charCodeAt(i) & 0x7f);
    }
  }

  public drainOutput(): string {
    if (this.outputBytes.length === 0) return "";
    let result = "";
    for (let i = 0; i < this.outputBytes.length; i++) {
      const b = this.outputBytes[i]!;
      if (b !== 0x00) {
        result += String.fromCharCode(b);
      }
    }
    this.outputBytes = [];
    return result;
  }

  public getRAM(): Uint8Array {
    return this.ram;
  }

  public loadRAM(data: Uint8Array): void {
    const minBytes = MIN_MEMORY_KB * 1024;
    const maxBytes = MAX_MEMORY_KB * 1024;
    if (data.length < minBytes || data.length > maxBytes || data.length % 1024 !== 0) {
      throw new Error(
        `Invalid RAM snapshot size ${data.length}; expected ${minBytes}-${maxBytes} bytes (multiple of 1024)`
      );
    }
    if (this.ram.length !== data.length) {
      this.ram = new Uint8Array(data.length);
    }
    this.ram.set(data);
  }
}
