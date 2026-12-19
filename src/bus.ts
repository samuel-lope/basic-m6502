/**
 * Memory & I/O Bus for the MOS 6502 Microsoft BASIC emulator.
 *
 * Memory Map (64 KB address space):
 *   0x0000 - 0x7FFF : 32 KB Read/Write RAM (Zero Page $00xx, Stack $01xx, BASIC RAM $0200-$7FFF)
 *   0x8000 - 0xCFFF : BASIC ROM (read-only)
 *   0xD000 - 0xD00F : Memory-Mapped I/O registers (Worker <-> BASIC boundary)
 *     0xD000 (OUTCH)  - Write: append ASCII byte to outputBuffer
 *     0xD001 (INCH)   - Read:  shift ASCII byte from inputQueue; sets waitingForInput if empty
 *     0xD002 (STATUS) - Read:  bit 0 = input available (0x01), bit 1 = Ctrl-C/break (0x02)
 *   0xD010 - 0xFFFF : BIOS stubs, monitor jump table ($FFEB-$FFF9), and 6502 vectors ($FFFA-$FFFF)
 */
export const RAM_SIZE = 0x8000; // 32 KB
export const ROM_BASE = 0x8000;
export const IO_BASE = 0xd000;
export const IO_END = 0xd00f;

export const IO_OUTCH = 0xd000;
export const IO_INCH = 0xd001;
export const IO_STATUS = 0xd002;

export class Bus {
  private readonly ram: Uint8Array;
  private readonly rom: Uint8Array;
  private readonly inputQueue: number[] = [];
  private outputBytes: number[] = [];
  private breakRequested = false;

  /**
   * Set to `true` when the CPU reads `IO_INCH` ($D001) while `inputQueue` is empty.
   * The execution loop inspects this flag to halt cleanly and return accumulated output
   * to the Cloudflare Worker client.
   */
  public waitingForInput = false;

  constructor(romData: Uint8Array) {
    if (romData.length !== 0x8000) {
      throw new Error(`ROM must be exactly 32768 bytes, got ${romData.length}`);
    }
    this.ram = new Uint8Array(RAM_SIZE);
    this.rom = new Uint8Array(romData);
  }

  public reset(): void {
    this.ram.fill(0);
    this.inputQueue.length = 0;
    this.outputBytes = [];
    this.breakRequested = false;
    this.waitingForInput = false;
  }

  public read(addr: number): number {
    const address = addr & 0xffff;

    if (address < RAM_SIZE) {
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

      return 0x00;
    }

    return this.rom[address - ROM_BASE] ?? 0xff;
  }

  public write(addr: number, value: number): void {
    const address = addr & 0xffff;
    const byte = value & 0xff;

    if (address < RAM_SIZE) {
      this.ram[address] = byte;
      return;
    }

    // === I/O BOUNDARY: BASIC -> Worker ===
    if (address >= IO_BASE && address <= IO_END) {
      if (address === IO_OUTCH) {
        // Mask high bit for clean 7-bit ASCII terminal output.
        this.outputBytes.push(byte & 0x7f);
      }
      return;
    }

    // Writes to ROM ($8000-$FFFF outside $D000-$D00F) are silently ignored.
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
        // Convert standalone \n to \r; skip \n immediately following \r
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

  public requestBreak(): void {
    this.breakRequested = true;
  }

  public clearBreak(): void {
    this.breakRequested = false;
  }

  public drainOutput(): string {
    if (this.outputBytes.length === 0) return "";
    let result = "";
    for (let i = 0; i < this.outputBytes.length; i++) {
      const b = this.outputBytes[i]!;
      // Skip NUL padding bytes emitted by BASIC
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
    if (data.length !== RAM_SIZE) {
      throw new Error(`Expected ${RAM_SIZE} bytes of RAM, got ${data.length}`);
    }
    this.ram.set(data);
  }
}
