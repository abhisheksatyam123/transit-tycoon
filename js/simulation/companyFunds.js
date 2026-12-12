/**
 * Company funds helpers. Real companies (economy.js createCompany) store `money`;
 * some older progression code and tests use `cash`. Read/write whichever exists, preferring `money`.
 */

/** Current spendable funds, or 0 when the company has no funds field. */
export function getFunds(company) {
  if (!company) return 0;
  if (typeof company.money === 'number') return company.money;
  if (typeof company.cash === 'number') return company.cash;
  return 0;
}

/** True when the company has a numeric funds field. */
export function hasFunds(company) {
  return !!company && (typeof company.money === 'number' || typeof company.cash === 'number');
}

/** Add (positive) or spend (negative) funds. Returns the new balance. */
export function addFunds(company, amount) {
  if (!company || !Number.isFinite(amount)) return getFunds(company);
  if (typeof company.money === 'number') company.money += amount;
  else if (typeof company.cash === 'number') company.cash += amount;
  return getFunds(company);
}
