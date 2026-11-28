/* loan.js — monthly-rest housing loan (Singapore convention).
   Instalments are rounded to cents (as banks quote them); balances and interest stay in doubles.
   Outstanding balance always comes from the schedule, never loan − sum(instalments). */

export const round2 = (x) => Math.round((x + Number.EPSILON * Math.sign(x)) * 100) / 100;

/* Excel PMT for a positive loan: payment per period. */
export function pmt(rate, n, pv) {
  if (n <= 0) return pv;
  if (Math.abs(rate) < 1e-12) return pv / n;
  return (pv * rate) / (1 - Math.pow(1 + rate, -n));
}

/* Excel FV-style balance after k payments. */
export function balanceAfter(rate, k, payment, pv) {
  if (Math.abs(rate) < 1e-12) return pv - payment * k;
  const g = Math.pow(1 + rate, k);
  return pv * g - (payment * (g - 1)) / rate;
}

/* Back-solve the monthly rate that amortises pv over n months with `payment` (Excel RATE). */
export function rateFromPayment(n, payment, pv) {
  if (n <= 0 || pv <= 0 || payment <= 0) return NaN;
  if (payment * n <= pv) return 0; // zero (or negative) rate — clamp to 0
  const f = (r) => pmt(r, n, pv) - payment;
  let lo = 0, hi = 1;
  while (f(hi) < 0 && hi < 100) hi *= 2;
  let r = payment / pv; // Newton from a decent start, bisection fallback
  for (let i = 0; i < 100; i++) {
    const fr = f(r), h = 1e-9, d = (f(r + h) - fr) / h;
    const next = r - fr / d;
    if (!isFinite(next) || next <= lo || next >= hi) break;
    if (Math.abs(next - r) < 1e-15) return next;
    r = next;
  }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/* Build the schedule.
   opts: { principal, tenureMonths, repriceMonth,
           p1: {mode:"rate"|"instalment", rate (annual decimal), instalment (monthly)},
           p2: {...same}, months }
   Returns { rows:[{m, opening, rate, instalment, interest, principal, closing}], r1, r2, pmt1, pmt2, balAtReprice } */
export function schedule(o) {
  const L = o.principal, T = o.tenureMonths, R = Math.min(o.repriceMonth, T);
  let pmt1, r1;
  if (o.p1.mode === "instalment") {
    pmt1 = round2(o.p1.instalment);
    r1 = rateFromPayment(T, pmt1, L) * 12;
  } else {
    r1 = o.p1.rate;
    pmt1 = round2(pmt(r1 / 12, T, L));
  }
  const balR = Math.max(0, balanceAfter(r1 / 12, R, pmt1, L));
  let pmt2, r2;
  const rest = T - R;
  if (o.p2.mode === "instalment") {
    pmt2 = round2(o.p2.instalment);
    r2 = rest > 0 ? rateFromPayment(rest, pmt2, balR) * 12 : r1;
  } else {
    r2 = o.p2.rate;
    pmt2 = rest > 0 ? round2(pmt(r2 / 12, rest, balR)) : 0;
  }
  const rows = [];
  let bal = L;
  const N = Math.max(0, o.months | 0);
  for (let m = 1; m <= N; m++) {
    const rate = m <= R ? r1 : r2;
    const opening = bal;
    const interest = opening * rate / 12;
    let inst = m <= R ? pmt1 : pmt2;
    if (opening <= 0) inst = 0;
    else if (inst > opening + interest || m >= T) inst = opening + interest; // final payment clears it
    const principal = inst - interest;
    bal = opening - principal;
    if (Math.abs(bal) < 1e-6) bal = 0;
    rows.push({ m, opening, rate, instalment: inst, interest, principal, closing: bal });
  }
  return { rows, r1, r2, pmt1, pmt2, balAtReprice: balR };
}
