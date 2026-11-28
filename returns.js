/* returns.js — XIRR (Excel actual/365 on dated flows), CAGRs, bisection helpers. */

const DAY = 86400000;

function npv(rate, flows, t0) {
  let s = 0;
  for (const { date, amount } of flows) s += amount / Math.pow(1 + rate, (date - t0) / DAY / 365);
  return s;
}
function dnpv(rate, flows, t0) {
  let s = 0;
  for (const { date, amount } of flows) {
    const t = (date - t0) / DAY / 365;
    s -= (t * amount) / Math.pow(1 + rate, t + 1);
  }
  return s;
}

/* flows: [{date: Date, amount}] — first flow is t0 (as Excel). Returns NaN if no sign change. */
export function xirr(flows, guess = 0.1) {
  if (!flows.length) return NaN;
  const hasPos = flows.some((f) => f.amount > 0), hasNeg = flows.some((f) => f.amount < 0);
  if (!hasPos || !hasNeg) return NaN;
  const t0 = flows[0].date;
  let r = guess;
  for (let i = 0; i < 100; i++) {
    const f = npv(r, flows, t0), d = dnpv(r, flows, t0);
    if (!isFinite(f) || !isFinite(d) || d === 0) break;
    const next = r - f / d;
    if (!isFinite(next) || next <= -0.999999) break;
    if (Math.abs(next - r) < 1e-12) return next;
    r = next;
  }
  // Bisection fallback on (-0.9999, hi]
  let lo = -0.9999, hi = 10;
  let flo = npv(lo, flows, t0), fhi = npv(hi, flows, t0);
  if (flo * fhi > 0) return NaN;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2, fm = npv(mid, flows, t0);
    if (Math.abs(fm) < 1e-9) return mid;
    if (fm * flo > 0) { lo = mid; flo = fm; } else { hi = mid; }
  }
  return (lo + hi) / 2;
}

/* Monthly-grid IRR annualised: (1+irr)^12 - 1 (cross-check only). */
export function irrMonthlyAnnualised(amounts) {
  const f = (r) => amounts.reduce((s, a, i) => s + a / Math.pow(1 + r, i), 0);
  let lo = -0.99, hi = 1;
  if (f(lo) * f(hi) > 0) return NaN;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) * f(lo) > 0) lo = mid; else hi = mid;
  }
  return Math.pow(1 + (lo + hi) / 2, 12) - 1;
}

export function cagr(end, start, years) {
  if (!(start > 0) || !(end > 0) || !(years > 0)) return NaN;
  return Math.pow(end / start, 1 / years) - 1;
}

/* Find x in [lo, hi] with f(x) = 0 for increasing f, by bisection. */
export function bisect(f, lo, hi, tol = 0.005) {
  let flo = f(lo), fhi = f(hi);
  let guard = 0;
  while (fhi < 0 && guard++ < 20) { lo = hi; flo = fhi; hi *= 2; fhi = f(hi); }
  if (flo > 0 || fhi < 0) return NaN;
  for (let i = 0; i < 200 && hi - lo > tol; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
