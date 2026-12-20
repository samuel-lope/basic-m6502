/**
 * Real-time clock pacing for the emulated machine.
 *
 * The clock applies to the WebSocket terminal only (the HTTP /exec API keeps
 * the burst model as its fast path). While a program runs under the clock,
 * the CPU may only execute as many cycles as the wall clock has granted at
 * the configured rate: at 1 MHz the machine advances 1,000 cycles per real
 * millisecond, exactly like the original hardware. Execution is delivered in
 * ticks of CLOCK_TICK_MS via Durable Object alarms.
 */

export const CLOCK_DEFAULT_HZ = 1_000_000;

/** Sentinel rate: no pacing, run in bursts (the pre-clock behaviour). */
export const CLOCK_TURBO_HZ = 0;

export const CLOCK_MAX_HZ = 4_000_000;

/** Wall-clock interval between paced execution ticks. */
export const CLOCK_TICK_MS = 100;

/**
 * A single paced slice never executes more machine time than this, so a
 * delayed alarm (hibernation, eviction) cannot turn into a long burst.
 */
export const CLOCK_MAX_SLICE_MS = 500;

export function parseClockHz(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") {
    return undefined;
  }
  const num = typeof raw === "string" ? Number(raw) : raw;
  if (
    typeof num !== "number" ||
    !Number.isInteger(num) ||
    num < 0 ||
    num > CLOCK_MAX_HZ
  ) {
    throw new RangeError(
      `clockHz must be an integer between 0 (turbo) and ${CLOCK_MAX_HZ}`
    );
  }
  return num;
}

/**
 * Cycles the wall clock grants for `elapsedMs` of real time at `clockHz`.
 * Elapsed time is clamped to [0, CLOCK_MAX_SLICE_MS]; the result is at least
 * 1 cycle for a positive rate so a tick always makes progress.
 */
export function clockBudgetCycles(clockHz: number, elapsedMs: number): number {
  if (clockHz <= 0) {
    return 0; // turbo: pacing does not apply
  }
  const clamped = Math.min(Math.max(elapsedMs, 0), CLOCK_MAX_SLICE_MS);
  return Math.max(1, Math.floor((clockHz * clamped) / 1000));
}
