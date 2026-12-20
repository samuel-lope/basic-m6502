import { detokenizeProgramFromRAM } from "./basic-tokenizer";
import { Bus, type FlashOp } from "./bus";
import { CPU6502 } from "./cpu6502";
import {
  FlashError,
  type FlashStore,
  normalizeFilename,
} from "./flash";

export interface RunResult {
  output: string;
  stopReason: "waiting_for_input" | "cycle_budget_exceeded";
  cycles: number;
}

const LOAD_CYCLE_BUDGET = 4_000_000;

async function handleFlashOp(
  sessionId: string,
  op: FlashOp,
  bus: Bus,
  flash: FlashStore
): Promise<{ pendingLoadContent?: string }> {
  const vol = await flash.getVolume(sessionId);
  if (!vol.enabled) {
    bus.flashStatus = 1;
    bus.appendOutput("\r\n?FLASH NOT ENABLED\r\n");
    return {};
  }

  if (op.op === "FILES") {
    bus.flashStatus = 0;
    let out = `\r\nFLASH VOLUME (${Math.round(vol.capacityBytes / 1024)} KB):\r\n`;
    if (vol.files.length === 0) {
      out += "  (EMPTY)\r\n";
    } else {
      for (const f of vol.files) {
        out += `  ${f.filename.padEnd(20, " ")} ${String(f.sizeBytes).padStart(6, " ")} B\r\n`;
      }
    }
    out += `${vol.usedBytes} USED / ${vol.freeBytes} FREE\r\n`;
    bus.appendOutput(out);
    return {};
  }

  let filename: string;
  try {
    filename = normalizeFilename(op.filename);
  } catch (err) {
    bus.flashStatus = 4;
    const msg = err instanceof Error ? err.message.toUpperCase() : "INVALID FILENAME";
    bus.appendOutput(`\r\n?${msg}\r\n`);
    return {};
  }

  if (op.op === "SAVE") {
    const source = detokenizeProgramFromRAM(bus.getRAM());
    if (!source.trim()) {
      bus.flashStatus = 4;
      bus.appendOutput("\r\n?NO PROGRAM IN MEMORY\r\n");
      return {};
    }
    try {
      const saved = await flash.putFile(sessionId, filename, source);
      bus.flashStatus = 0;
      bus.appendOutput(`\r\nSAVED ${saved.filename} (${saved.sizeBytes} BYTES)\r\n`);
    } catch (err) {
      if (err instanceof FlashError && err.code === "FLASH_FULL") {
        bus.flashStatus = 3;
        bus.appendOutput("\r\n?FLASH FULL\r\n");
      } else {
        bus.flashStatus = 4;
        bus.appendOutput("\r\n?FLASH WRITE ERROR\r\n");
      }
    }
    return {};
  }

  if (op.op === "LOAD") {
    const file = await flash.getFile(sessionId, filename);
    if (!file) {
      bus.flashStatus = 2;
      bus.appendOutput(`\r\n?FILE NOT FOUND: ${filename}\r\n`);
      return {};
    }
    bus.flashStatus = 0;
    return { pendingLoadContent: file.content };
  }

  if (op.op === "KILL") {
    const deleted = await flash.deleteFile(sessionId, filename);
    if (!deleted) {
      bus.flashStatus = 2;
      bus.appendOutput(`\r\n?FILE NOT FOUND: ${filename}\r\n`);
    } else {
      bus.flashStatus = 0;
      bus.appendOutput(`\r\nDELETED ${filename}\r\n`);
    }
    return {};
  }

  return {};
}

function loadProgramSilently(
  cpu: CPU6502,
  bus: Bus,
  content: string,
  filename: string
): number {
  const savedQueue = bus.takeInputQueue();
  const savedOutput = bus.drainOutput();

  const lines = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  bus.enqueueInput("NEW\r");
  for (const line of lines) {
    bus.enqueueInput(`${line}\r`);
  }

  let cycles = 0;
  while (cycles < LOAD_CYCLE_BUDGET) {
    const stepCycles = cpu.step();
    if (bus.waitingForInput) {
      break;
    }
    cycles += stepCycles;
  }

  const loadEcho = bus.drainOutput();
  const errMatch = loadEcho.match(/\?[A-Z0-9/]+ ERROR[^\r\n]*/);
  const byteCount = new TextEncoder().encode(content).length;

  bus.appendOutput(savedOutput);
  if (errMatch) {
    bus.appendOutput(`\r\n${errMatch[0]}\r\nOK\r\n`);
  } else {
    bus.appendOutput(`\r\nLOADED ${filename} (${byteCount} BYTES)\r\nOK\r\n`);
  }

  bus.restoreInputQueue(savedQueue);
  return cycles;
}

/**
 * Execute the 6502 CPU asynchronously, bridging synchronous MMIO Flash commands
 * ($FF03-$FF05) to the async D1/Memory FlashStore.
 */
export async function runWithFlashBridge(
  sessionId: string,
  cpu: CPU6502,
  bus: Bus,
  flash: FlashStore,
  maxCycles: number
): Promise<RunResult> {
  let cycles = 0;
  let stopReason: "waiting_for_input" | "cycle_budget_exceeded" =
    "cycle_budget_exceeded";
  let pendingLoad: {
    filename: string;
    content: string;
    savedQueue: number[];
  } | null = null;

  while (cycles < maxCycles) {
    const stepCycles = cpu.step();
    cycles += stepCycles;

    if (bus.pendingFlashOp) {
      const op = bus.pendingFlashOp;
      bus.pendingFlashOp = null;
      const res = await handleFlashOp(sessionId, op, bus, flash);
      if (res.pendingLoadContent !== undefined) {
        pendingLoad = {
          filename: normalizeFilename(op.filename),
          content: res.pendingLoadContent,
          savedQueue: bus.takeInputQueue(),
        };
      }
    }

    if (bus.waitingForInput) {
      if (pendingLoad) {
        const loadTarget = pendingLoad;
        pendingLoad = null;
        cycles += loadProgramSilently(
          cpu,
          bus,
          loadTarget.content,
          loadTarget.filename
        );
        bus.restoreInputQueue(loadTarget.savedQueue);
        if (bus.hasPendingInput()) {
          continue;
        }
      }
      stopReason = "waiting_for_input";
      break;
    }
  }

  return {
    output: bus.drainOutput(),
    stopReason,
    cycles,
  };
}
