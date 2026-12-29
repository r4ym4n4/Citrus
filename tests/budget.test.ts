import { describe, expect, it } from "vitest";

import {
  calculateBudget,
  formatDuration,
  getDaysInLocalMonth,
  getLocalMonthElapsedFraction,
  parseFrenchAmount,
} from "../lib/budget";

describe("parseFrenchAmount", () => {
  it("accepts French decimal commas and rounds to cents", () => {
    expect(parseFrenchAmount("2450,5")).toEqual({ ok: true, value: 2450.5 });
    expect(parseFrenchAmount("-0,004").ok).toBe(false);
    expect(parseFrenchAmount("2450,50")).toEqual({ ok: true, value: 2450.5 });
  });

  it("accepts a decimal point and French grouping spaces", () => {
    expect(parseFrenchAmount("1 234,56")).toEqual({ ok: true, value: 1234.56 });
    expect(parseFrenchAmount("1 234.5")).toEqual({ ok: true, value: 1234.5 });
    expect(parseFrenchAmount(".5")).toEqual({ ok: true, value: 0.5 });
  });

  it("rejects empty, malformed, over-precision, and excessive amounts with a message", () => {
    for (const value of ["", "bonjour", "1,234", "1,234.56", "1 23,00", "-0,004", "100000000000,00"]) {
      const result = parseFrenchAmount(value);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.message.length).toBeGreaterThan(0);
    }
  });
});

describe("local calendar helpers", () => {
  it("recognizes leap-year February and the inclusive remaining-day count", () => {
    const startOfLeapFebruary = new Date(2024, 1, 1, 0, 0, 0);
    const lastDayOfFebruary = new Date(2024, 1, 29, 23, 59, 0);
    expect(getDaysInLocalMonth(startOfLeapFebruary)).toBe(29);
    expect(calculateBudget(100, 0, lastDayOfFebruary)?.daysRemaining).toBe(1);
  });

  it("starts at zero elapsed on the first local day and advances by local clock time", () => {
    expect(getLocalMonthElapsedFraction(new Date(2026, 3, 1, 0, 0, 0))).toBe(0);
    expect(getLocalMonthElapsedFraction(new Date(2026, 3, 1, 12, 0, 0))).toBeCloseTo(
      0.5 / 30,
      10,
    );
    expect(getLocalMonthElapsedFraction(new Date(2026, 3, 30, 23, 59, 59))).toBeLessThan(1);
  });
});

describe("calculateBudget", () => {
  it("calculates gross, 21/144 savings, net, and the inclusive daily amount", () => {
    const result = calculateBudget(144, 12, new Date(2026, 0, 1, 0, 0, 0));
    expect(result).not.toBeNull();
    expect(result).toMatchObject({
      grossFunds: 132,
      estimatedSavings: 21,
      netFunds: 111,
      netPerRemainingDay: 3.58,
      daysRemaining: 31,
      pacedAvailability: -12,
    });
  });

  it("uses account balance rather than gross funds for savings, and subtracts credit from pace", () => {
    const result = calculateBudget(1000, 100, new Date(2026, 5, 16, 12, 0, 0));
    expect(result?.estimatedSavings).toBe(145.83);
    expect(result?.grossFunds).toBe(900);
    expect(result?.netFunds).toBe(754.17);
    expect(result?.pacedAvailability).toBe(341.32);
  });

  it("keeps savings at zero for zero and negative balances without creating non-finite outputs", () => {
    for (const balance of [0, -500]) {
      const result = calculateBudget(balance, 0, new Date(2026, 6, 10, 10, 0, 0));
      expect(result?.estimatedSavings).toBe(0);
      expect(result).not.toBeNull();
      for (const value of Object.values(result!)) {
        if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
      }
    }
    expect(calculateBudget(-500, 0, new Date(2026, 6, 10))?.hourlyPace).toBeLessThan(0);
  });

  it("estimates a return to zero only when availability is negative and accrual is positive", () => {
    const deficit = calculateBudget(144, 1, new Date(2026, 2, 1, 0, 0, 0));
    expect(deficit?.timeToEquilibriumSeconds).toBeGreaterThan(0);
    expect(Number.isFinite(deficit?.timeToEquilibriumSeconds)).toBe(true);

    const alreadyBalanced = calculateBudget(144, 0, new Date(2026, 2, 1, 0, 0, 0));
    expect(alreadyBalanced?.pacedAvailability).toBe(0);
    expect(alreadyBalanced?.timeToEquilibriumSeconds).toBeNull();

    const cannotRecover = calculateBudget(-100, 1, new Date(2026, 2, 1, 0, 0, 0));
    expect(cannotRecover?.timeToEquilibriumSeconds).toBeNull();
  });

  it("rejects invalid numbers, negative utilized credit, and invalid dates", () => {
    expect(calculateBudget(Number.NaN, 0)).toBeNull();
    expect(calculateBudget(100, Number.POSITIVE_INFINITY)).toBeNull();
    expect(calculateBudget(100, -1)).toBeNull();
    expect(calculateBudget(100, 0, new Date(Number.NaN))).toBeNull();
  });
});

describe("formatDuration", () => {
  it("formats a finite estimate and rejects non-finite values", () => {
    expect(formatDuration(90_061)).toBe("1 j 1 h 1 min 1 s");
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatDuration(-1)).toBeNull();
  });
});
