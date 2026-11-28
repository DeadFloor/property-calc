/* cpf.js — CPF refund on sale: principal withdrawn plus accrued interest (planning-grade).
   Down-payment-type withdrawals compound annually from completion; each monthly CPF mortgage
   withdrawal compounds from its own month to the sale date. */

/* lumpSum: CPF used at completion (price + BSD/ABSD + any other); years: hold in years (days/365.25). */
export function lumpRefund(lumpSum, rate, years) {
  return lumpSum * Math.pow(1 + rate, years);
}

/* monthly: array of {m, amount}; N full months in the hold; stubYears: extra fraction after month N. */
export function mortgageRefund(monthly, rate, N, stubYears = 0) {
  let fv = 0, principal = 0;
  for (const { m, amount } of monthly) {
    principal += amount;
    fv += amount * Math.pow(1 + rate, (N - m) / 12 + stubYears);
  }
  return { fv, principal };
}
