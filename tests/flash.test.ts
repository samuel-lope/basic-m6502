import { describe, expect, it } from "vitest";
import { detokenizeProgramFromRAM } from "../src/basic-tokenizer";
import { Bus } from "../src/bus";
import { CPU6502 } from "../src/cpu6502";
import {
  FLASH_CAPACITY_BYTES,
  FLASH_TTL_DAYS,
  FlashError,
  MemoryFlashStore,
  normalizeFilename,
} from "../src/flash";
import { runWithFlashBridge } from "../src/flash-bridge";
import { ROM_DATA } from "../src/rom";

async function bootBasic(
  cpu: CPU6502,
  bus: Bus,
  flash: MemoryFlashStore,
  sessionId: string
): Promise<string> {
  cpu.reset();
  let res = await runWithFlashBridge(sessionId, cpu, bus, flash, 4_000_000);
  let output = res.output;
  if (output.includes("MEMORY SIZE")) {
    bus.enqueueInput("\r");
    res = await runWithFlashBridge(sessionId, cpu, bus, flash, 4_000_000);
    output += res.output;
  }
  if (output.includes("TERMINAL WIDTH")) {
    bus.enqueueInput("\r");
    res = await runWithFlashBridge(sessionId, cpu, bus, flash, 4_000_000);
    output += res.output;
  }
  return output;
}

describe("Flash Memory (256 KB) & BASIC .BAS Commands", () => {
  it("normalizes .BAS filenames and enforces 256 KB quota", async () => {
    expect(normalizeFilename("demo")).toBe("DEMO.BAS");
    expect(normalizeFilename("game_01.bas")).toBe("GAME_01.BAS");
    expect(() => normalizeFilename("../etc/passwd")).toThrow(FlashError);

    const flash = new MemoryFlashStore();
    await expect(
      flash.putFile("s1", "A.BAS", "10 PRINT 1\n")
    ).rejects.toThrow(FlashError);

    await flash.enableVolume("s1");
    const big = "10 REM " + "A".repeat(FLASH_CAPACITY_BYTES);
    await expect(flash.putFile("s1", "BIG.BAS", big)).rejects.toThrow(
      FlashError
    );
  });

  it("supports SAVE, NEW, FILES, LOAD, RUN, and KILL end-to-end in BASIC", async () => {
    const bus = new Bus(ROM_DATA, 54);
    const cpu = new CPU6502(bus);
    const flash = new MemoryFlashStore();
    const sid = "flash-test";
    await flash.enableVolume(sid);

    await bootBasic(cpu, bus, flash, sid);

    // Enter a program and SAVE it
    bus.enqueueInput('10 FOR I=1 TO 3\r20 PRINT "FLASH";I\r30 NEXT I\r');
    await runWithFlashBridge(sid, cpu, bus, flash, 500_000);

    const detok = detokenizeProgramFromRAM(bus.getRAM());
    expect(detok).toContain("10 FOR I=1 TO 3");
    expect(detok).toContain('20 PRINT "FLASH";I');

    bus.enqueueInput('SAVE "DEMO"\r');
    const saveRes = await runWithFlashBridge(sid, cpu, bus, flash, 500_000);
    expect(saveRes.output).toContain("SAVED DEMO.BAS");

    // Clear RAM, list FILES, LOAD back, and RUN
    bus.enqueueInput("NEW\rFILES\r");
    const filesRes = await runWithFlashBridge(sid, cpu, bus, flash, 500_000);
    expect(filesRes.output).toContain("FLASH VOLUME (256 KB):");
    expect(filesRes.output).toContain("DEMO.BAS");

    bus.enqueueInput('LOAD "DEMO.BAS"\rRUN\r');
    const loadRunRes = await runWithFlashBridge(sid, cpu, bus, flash, 500_000);
    expect(loadRunRes.output).toContain("LOADED DEMO.BAS");
    expect(loadRunRes.output).toContain("FLASH 1");
    expect(loadRunRes.output).toContain("FLASH 2");
    expect(loadRunRes.output).toContain("FLASH 3");

    // Delete file with KILL
    bus.enqueueInput('KILL "DEMO"\rFILES\r');
    const killRes = await runWithFlashBridge(sid, cpu, bus, flash, 500_000);
    expect(killRes.output).toContain("DELETED DEMO.BAS");
    expect(killRes.output).toContain("(EMPTY)");
  });

  it("reports ?FLASH NOT ENABLED when Flash is disabled", async () => {
    const bus = new Bus(ROM_DATA, 32);
    const cpu = new CPU6502(bus);
    const flash = new MemoryFlashStore();
    const sid = "no-flash";

    await bootBasic(cpu, bus, flash, sid);

    bus.enqueueInput("FILES\r");
    const res = await runWithFlashBridge(sid, cpu, bus, flash, 500_000);
    expect(res.output).toContain("?FLASH NOT ENABLED");
  });

  it("renews 30-day rolling TTL on access and purges expired volumes", async () => {
    const flash = new MemoryFlashStore();
    const day0 = new Date("2026-01-01T00:00:00.000Z");
    const day20 = new Date(day0.getTime() + 20 * 24 * 60 * 60 * 1000);
    const day35 = new Date(day0.getTime() + 35 * 24 * 60 * 60 * 1000);
    const day51 = new Date(day0.getTime() + (20 + FLASH_TTL_DAYS + 1) * 24 * 60 * 60 * 1000);

    await flash.enableVolume("active-slug", day0);
    await flash.putFile("active-slug", "KEEP.BAS", "10 PRINT 1\n", day0);

    await flash.enableVolume("stale-slug", day0);
    await flash.putFile("stale-slug", "OLD.BAS", "10 PRINT 2\n", day0);

    // Access active-slug on day 20 -> renews TTL to day 50
    expect(await flash.touchVolume("active-slug", day20)).toBe(true);
    const volAt20 = await flash.getVolume("active-slug", day20);
    expect(volAt20.expiresAt).toBe(
      new Date(day20.getTime() + FLASH_TTL_DAYS * 86_400_000).toISOString()
    );

    // On day 35: stale-slug is expired, active-slug is still alive
    const purgeRes = await flash.purgeExpiredVolumes(day35);
    expect(purgeRes).toEqual({ deletedVolumes: 1, deletedFiles: 1 });
    expect((await flash.getVolume("active-slug", day35)).files).toHaveLength(1);
    expect((await flash.getVolume("stale-slug", day35)).enabled).toBe(false);

    // On day 66 (31 days after day 35): active-slug expires lazily on access
    const expiredVol = await flash.getVolume("active-slug", new Date(day35.getTime() + 31 * 86_400_000));
    expect(expiredVol.enabled).toBe(false);
    expect(expiredVol.files).toEqual([]);
    expect(expiredVol.expiresAt).toBeNull();
    expect(day51.getTime()).toBeGreaterThan(day35.getTime());
  });
});
