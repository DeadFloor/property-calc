/* budget.js — "Budget for your next home": what the money from this sale can buy.
   Pure functions. BSD tiers come from rates.js (IRAS, residential, on/after 15 Feb 2023).
   Additional Buyer's Stamp Duty (ABSD) is NOT modelled. */
import { bsd } from "./rates.js";

export const MIN_CASH_FRACTION = 0.05; // at least 5% of the price must be paid in cash
export const OLD_SHEET_FLAT_RATE = 0.04; // the old spreadsheet's flat "4% + legal fees" shortcut

const clampLtv = (pct) => Math.min(0.99, Math.max(0, (isFinite(pct) ? pct : 0) / 100));

/* One target price. funds = cash in hand + CPF refund back to the Ordinary Account. */
export function budgetFor(price, funds, ltvPct, legal) {
  const l = clampLtv(ltvPct), dp = price * (1 - l), minCash = Math.min(MIN_CASH_FRACTION * price, dp);
  const duty = bsd(price);
  return {
    price, bsd: duty, legal, oldFlatBsd: price * OLD_SHEET_FLAT_RATE, oldFlatTotal: price * OLD_SHEET_FLAT_RATE + legal,
    loan: price * l, downpayment: dp, minCash, restCashOrCpf: dp - minCash,
    leftover: funds - dp - duty - legal,
  };
}

/* Highest price P with  P × (1 − LTV) + BSD(P) + legal = funds.  Bisection (the BSD tiers make it piecewise). */
export function maxAffordable(funds, ltvPct, legal) {
  const l = clampLtv(ltvPct), room = funds - legal;
  if (!(room > 0)) return { price: 0, iterations: 0, leftover: funds - legal };
  const f = (P) => P * (1 - l) + bsd(P) + legal - funds; // increasing in P
  let lo = 0, hi = funds / (1 - l); // BSD ≥ 0, so the answer can't exceed this
  let it = 0;
  while (hi - lo > 0.005 && it < 200) {
    const mid = (lo + hi) / 2;
    if (f(mid) <= 0) lo = mid; else hi = mid;
    it++;
  }
  return { price: lo, iterations: it, leftover: -f(lo) };
}

/* The old sheet's method, for comparison and for the regression test:
   P = (funds − (flat 4% × highest tier price + legal)) / (1 − LTV).   Sheet cell P15 = 4 × (N14 + N15 − S12). */
export function sheetStyleMax(funds, ltvPct, topTierPrice, legal, flat = OLD_SHEET_FLAT_RATE) {
  return (funds - (topTierPrice * flat + legal)) / (1 - clampLtv(ltvPct));
}

export function budget(funds, inputs) {
  const prices = [inputs.budgetP1, inputs.budgetP2, inputs.budgetP3].filter((x) => typeof x === "number" && x > 0);
  const legal = isFinite(inputs.budgetLegal) ? inputs.budgetLegal : 0;
  const ltv = isFinite(inputs.budgetLtv) ? inputs.budgetLtv : 75;
  const top = prices.length ? Math.max(...prices) : 0;
  return {
    funds, ltv, legal,
    rows: prices.map((p) => budgetFor(p, funds, ltv, legal)),
    max: maxAffordable(funds, ltv, legal),
    sheetMax: top ? sheetStyleMax(funds, ltv, top, legal) : NaN,
  };
}
