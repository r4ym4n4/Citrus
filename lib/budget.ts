export const SAVINGS_NUMERATOR = 21;
export const SAVINGS_DENOMINATOR = 144;
export const SAVINGS_PERCENT = (SAVINGS_NUMERATOR / SAVINGS_DENOMINATOR) * 100;
export const MAX_MONEY_AMOUNT = 99_999_999_999.99;

const DAY_MS = 24 * 60 * 60 * 1000;
const GROUPING_SPACE = /[ \u00a0\u202f]/g;

export type ParsedAmount =
  | { ok: true; value: number }
  | { ok: false; message: string };

export type BudgetResult = {
  grossFunds: number;
  estimatedSavings: number;
  savingsPercent: number;
  netFunds: number;
  netPerRemainingDay: number;
  daysRemaining: number;
  daysInMonth: number;
  monthElapsedFraction: number;
  pacedAvailability: number;
  hourlyPace: number;
  dailyPace: number;
  timeToEquilibriumSeconds: number | null;
};

/** Accepts French decimal commas, optional point decimals, and conventional French grouping spaces. */
export function parseFrenchAmount(raw: string): ParsedAmount {
  const input = raw.trim();
  if (!input) {
    return { ok: false, message: "Entrez un montant." };
  }

  const match = /^([+-]?)(?:(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,](\d{0,2}))?|[.,](\d{1,2}))$/.exec(
    input,
  );
  if (!match) {
    return {
      ok: false,
      message: "Utilisez une virgule ou un point, avec au plus 2 décimales.",
    };
  }

  const sign = match[1] === "-" ? -1 : 1;
  const whole = (match[2] ?? "0").replace(GROUPING_SPACE, "");
  const fraction = match[3] ?? match[4] ?? "";
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  const parsed = sign * cents / 100;

  if (!Number.isFinite(parsed)) {
    return { ok: false, message: "Ce montant ne peut pas être représenté." };
  }
  if (Math.abs(parsed) > MAX_MONEY_AMOUNT) {
    return {
      ok: false,
      message: "Le montant maximal accepté est de 99 999 999 999,99 $.",
    };
  }

  return { ok: true, value: roundMoney(parsed) };
}

/** Savings rates have two decimal places, from 0% to 100%. */
export function parseSavingsPercent(raw: string): ParsedAmount {
  const parsed = parseFrenchAmount(raw);
  if (!parsed.ok) return { ok: false, message: "Entrez un pourcentage de 0 à 100, avec jusqu’à 2 décimales." };
  if (parsed.value < 0 || parsed.value > 100) {
    return { ok: false, message: "Le taux d’épargne doit être entre 0 et 100 %." };
  }
  return parsed;
}

function toCents(value: number): bigint {
  // A valid input has at most two decimals and its cents fit safely in a JS integer.
  return BigInt(Math.sign(value)) * BigInt(Math.round(Math.abs(value) * 100));
}

function centsToMoney(value: bigint): number {
  return Number(value) / 100;
}

/** Round exact rational cents to nearest cent, half away from zero. */
function roundRatio(numerator: bigint, denominator: bigint): bigint {
  const sign = numerator < 0n ? -1n : 1n;
  const abs = numerator < 0n ? -numerator : numerator;
  return sign * ((abs * 2n + denominator) / (denominator * 2n));
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const absolute = Math.abs(value);
  const rounded = Math.sign(value) * Math.round((absolute + Number.EPSILON * absolute) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function getDaysInLocalMonth(date: Date): number | null {
  if (!Number.isFinite(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

/** Fraction of a fixed 24-hour local calendar month elapsed, including the current local time. */
export function getLocalMonthElapsedFraction(date: Date): number | null {
  const daysInMonth = getDaysInLocalMonth(date);
  if (daysInMonth === null) return null;

  const elapsedMilliseconds =
    (date.getDate() - 1) * DAY_MS +
    date.getHours() * 60 * 60 * 1000 +
    date.getMinutes() * 60 * 1000 +
    date.getSeconds() * 1000 +
    date.getMilliseconds();

  return Math.min(1, Math.max(0, elapsedMilliseconds / (daysInMonth * DAY_MS)));
}

/**
 * A null rate preserves the original exact 21/144 savings rule.
 * An explicit percentage is limited to 0–100 with two decimal places.
 * All monetary calculations are performed in integer cents and ratios are
 * rounded only once at the point of display, not by multiplying a rounded pace.
 */
export function calculateBudget(
  balance: number,
  utilizedCredit: number,
  now: Date = new Date(),
  savingsPercent: number | null = null,
): BudgetResult | null {
  if (
    !Number.isFinite(balance) || Math.abs(balance) > MAX_MONEY_AMOUNT ||
    !Number.isFinite(utilizedCredit) || utilizedCredit < 0 || utilizedCredit > MAX_MONEY_AMOUNT ||
    !Number.isFinite(now.getTime()) ||
    (savingsPercent !== null && (
      !Number.isFinite(savingsPercent) || savingsPercent < 0 || savingsPercent > 100 ||
      Math.abs(savingsPercent * 100 - Math.round(savingsPercent * 100)) > 1e-8
    ))
  ) return null;

  const daysInMonth = getDaysInLocalMonth(now);
  const monthElapsedFraction = getLocalMonthElapsedFraction(now);
  if (daysInMonth === null || monthElapsedFraction === null) return null;

  const daysRemaining = daysInMonth - now.getDate() + 1;
  const balanceCents = toCents(balance);
  const creditCents = toCents(utilizedCredit);
  const positiveBalance = balanceCents > 0n ? balanceCents : 0n;
  const savingsCents = savingsPercent === null
    ? roundRatio(positiveBalance * BigInt(SAVINGS_NUMERATOR), BigInt(SAVINGS_DENOMINATOR))
    : roundRatio(positiveBalance * BigInt(Math.round(savingsPercent * 100)), 10000n);
  const grossCents = balanceCents - creditCents;
  const netCents = grossCents - savingsCents;
  const baseCents = balanceCents - savingsCents;
  const monthMs = BigInt(daysInMonth * DAY_MS);
  const elapsedMs = BigInt(
    (now.getDate() - 1) * DAY_MS + now.getHours() * 3600000 +
      now.getMinutes() * 60000 + now.getSeconds() * 1000 + now.getMilliseconds()
  );
  const pacedNumerator = baseCents * elapsedMs - creditCents * monthMs;
  const pacedCents = roundRatio(pacedNumerator, monthMs);

  let timeToEquilibriumSeconds: number | null = null;
  // A positive pace cannot recover an expense equal to or greater than the
  // entire month's available base before the local month resets.
  if (pacedCents < 0n && baseCents > 0n && creditCents < baseCents) {
    const denominator = baseCents * 1000n;
    const deficit = -pacedNumerator;
    const seconds = (deficit + denominator - 1n) / denominator;
    timeToEquilibriumSeconds = Number(seconds);
  }

  return {
    grossFunds: centsToMoney(grossCents),
    estimatedSavings: centsToMoney(savingsCents),
    savingsPercent: savingsPercent ?? SAVINGS_PERCENT,
    netFunds: centsToMoney(netCents),
    netPerRemainingDay: centsToMoney(roundRatio(netCents, BigInt(daysRemaining))),
    daysRemaining, daysInMonth, monthElapsedFraction,
    pacedAvailability: centsToMoney(pacedCents),
    hourlyPace: centsToMoney(roundRatio(baseCents, BigInt(daysInMonth * 24))),
    dailyPace: centsToMoney(roundRatio(baseCents, BigInt(daysInMonth))),
    timeToEquilibriumSeconds,
  };
}

export function formatDuration(totalSeconds: number): string | null {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return null;
  let remaining = Math.ceil(totalSeconds);
  const days = Math.floor(remaining / 86_400);
  remaining %= 86_400;
  const hours = Math.floor(remaining / 3_600);
  remaining %= 3_600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `${days} j ${hours} h ${minutes} min ${seconds} s`;
}
