/**
 * Billing countries we do not accept payments from (sanctions and payment provider restrictions).
 * The checkout list in the frontend is generated without them (frontend/scripts/build-geo-data.py).
 */
export const BLOCKED_COUNTRIES = ['RU', 'BY', 'IR', 'KP', 'CU', 'SY', 'AF', 'MM', 'SD', 'SS', 'VE'];
export const BLOCKED_COUNTRY_MESSAGE = 'We cannot accept payments with a billing address in this country.';
