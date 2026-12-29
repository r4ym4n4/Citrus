/**
 * Public, developer-verified PayPal contribution destination for Citrus.
 * This exact URL was verified by previewing the official PayPal page: CAD, the verified project developer,
 * donor chooses the amount, no recurring payments or digital benefits.
 * Merchant ID is a public payment destination, not a secret or bank account.
 *
 * Deliberately allow only this exact canonical URL: no alternate recipient,
 * currency, amount, redirect, repeated parameter or recurring payment.
 * A future destination requires independent verification and a code review.
 */
export const VERIFIED_CITRUS_PAYPAL_URL = "https://www.paypal.com/donate/?business=VXSC7RRYQUWL8&no_recurring=1&item_name=Support+Citrus%2C+a+free+budgeting+app+for+everyone.+Your+voluntary+contribution+helps+maintain+and+improve+it.+Thank+you%21&currency_code=CAD";

export function validatePayPalSupportUrl(value: unknown): string | null {
  return value === VERIFIED_CITRUS_PAYPAL_URL ? VERIFIED_CITRUS_PAYPAL_URL : null;
}

/** Missing env configuration uses the verified public default. Explicit empty
 * or altered configuration disables support without affecting the calculator. */
export function resolvePayPalSupportUrl(configuredValue: unknown): string | null {
  return validatePayPalSupportUrl(configuredValue === undefined ? VERIFIED_CITRUS_PAYPAL_URL : configuredValue);
}

export const supportUrl = resolvePayPalSupportUrl(process.env.EXPO_PUBLIC_CITRUS_PAYPAL_URL);

export type SupportOpenResult = "opened" | "unavailable" | "failed";

export async function openPayPalSupport(
  configuredUrl: unknown,
  openExternalUrl: (url: string) => Promise<unknown>,
): Promise<SupportOpenResult> {
  const verifiedFormat = validatePayPalSupportUrl(configuredUrl);
  if (verifiedFormat === null) return "unavailable";
  try {
    await openExternalUrl(verifiedFormat);
    // "Opened" means the OS accepted the link, NOT that any payment took place.
    return "opened";
  } catch {
    return "failed";
  }
}
