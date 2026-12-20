import { describe, expect, it } from "vitest";
import {
  CLOCK_DEFAULT_HZ,
  CLOCK_MAX_HZ,
  CLOCK_MAX_SLICE_MS,
  clockBudgetCycles,
  parseClockHz,
} from "../src/clock";

describe("parseClockHz", () => {
  it("passes through undefined for absent values", () => {
    expect(parseClockHz(undefined)).toBeUndefined();
    expect(parseClockHz(null)).toBeUndefined();
    expect(parseClockHz("")).toBeUndefined();
  });

  it("accepts turbo (0) and rates up to the maximum", () => {
    expect(parseClockHz(0)).toBe(0);
    expect(parseClockHz(500_000)).toBe(500_000);
    expect(parseClockHz("1000000")).toBe(1_000_000);
    expect(parseClockHz(CLOCK_MAX_HZ)).toBe(CLOCK_MAX_HZ);
  });

  it("rejects out-of-range and non-integer values", () => {
    expect(() => parseClockHz(-1)).toThrow(RangeError);
    expect(() => parseClockHz(CLOCK_MAX_HZ + 1)).toThrow(RangeError);
    expect(() => parseClockHz(1.5)).toThrow(RangeError);
    expect(() => parseClockHz("abc")).toThrow(RangeError);
  });
});

describe("clockBudgetCycles", () => {
  it("grants cycles in exact proportion to elapsed wall time", () => {
    expect(clockBudgetCycles(1_000_000, 100)).toBe(100_000);
    expect(clockBudgetCycles(500_000, 100)).toBe(50_000);
    expect(clockBudgetCycles(2_000_000, 100)).toBe(200_000);
    expect(clockBudgetCycles(CLOCK_DEFAULT_HZ, 250)).toBe(250_000);
  });

  it("clamps a long-delayed tick to the maximum slice", () => {
    expect(clockBudgetCycles(1_000_000, 60_000)).toBe(
      (1_000_000 * CLOCK_MAX_SLICE_MS) / 1000
    );
  });

  it("never grants a negative budget and always makes progress", () => {
    expect(clockBudgetCycles(1_000_000, -50)).toBe(1);
    expect(clockBudgetCycles(1_000_000, 0)).toBe(1);
  });

  it("returns 0 for turbo (pacing does not apply)", () => {
    expect(clockBudgetCycles(0, 100)).toBe(0);
  });
});
