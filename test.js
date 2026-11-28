/* Node tests, no dependencies:  node test.js
   - unit tests on the pure modules
   - example-defaults regression (values committed below)
   - spec §2.6 regression from a PRIVATE scenario file outside the repo:
       SCENARIO=/path/to/my-scenario.json node test.js
     default path: /workspace/steve/property-calculator/my-scenario.json — skipped with a notice if absent. */
import fs from "node:fs";
import { bsd, propertyTax, ssdRate, ssdAmount } from "./rates.js";
import { parseISO, addMonths, addYears, monthsBetween } from "./dates.js";
import { pmt, balanceAfter, rateFromPayment, schedule } from "./loan.js";
import { xirr, cagr } from "./returns.js";
import { EXAMPLE, compute, breakEven, sensitivity, yearly, toScenario, fromScenario, toCSV } from "./model.js";

let pass = 0, fail = 0, skipped = 0;
const results = [];
function check(name, got, want, tol) {
  const ok = typeof want === "number" ? Math.abs(got - want) <= tol : got === want;
  (ok ? pass++ : fail++);
  results.push({ name, got, want, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}: got ${fmt(got)}, want ${fmt(want)}${typeof want === "number" ? ` (±${tol})` : ""}`);
}
const fmt = (x) => (typeof x === "number" ? (Math.abs(x) < 1 ? x.toFixed(6) : x.toFixed(2)) : String(x));
const S1 = 1, PP = 0.0001; // S$1 tolerance; 0.01 percentage points

console.log("— Unit: rates.js");
check("BSD S$1,200,000", bsd(1200000), 32600, 0);
check("BSD S$1,000,000", bsd(1000000), 24600, 0);
check("BSD S$3,500,000", bsd(3500000), 149600, 0); // 1,800+3,600+19,200+20,000+75,000+30,000
check("BSD S$500,000.50 rounds down", bsd(500000.5), 9600, 0);
check("Property tax OO AV 40,000", propertyTax(40000, "oo"), 1120, 1e-9);
check("Property tax OO AV 100,000", propertyTax(100000, "oo"), 8620, 1e-9); // 0+1,120+600+2,500+1,400+3,000
check("Property tax NOO AV 40,000", propertyTax(40000, "noo"), 5600, 1e-9);
check("Property tax NOO AV 70,000", propertyTax(70000, "noo"), 14400, 1e-9); // 3,600+3,000+4,200+3,600
const A = parseISO("2025-07-07");
check("SSD exempt ON 4th anniversary (IRAS Ex. 3)", ssdRate(A, parseISO("2029-07-07"), addYears), 0, 0);
check("SSD 4% one day before 4th anniversary", ssdRate(A, parseISO("2029-07-06"), addYears), 0.04, 0);
check("SSD 16% in year 1", ssdRate(A, parseISO("2026-01-01"), addYears), 0.16, 0);
check("SSD 12% in year 2", ssdRate(A, parseISO("2026-07-07"), addYears), 0.12, 0);
check("SSD amount INT", ssdAmount(0.04, 1234567.89), 49382, 0);
check("29 Feb anniversary clamps to 28 Feb", addYears(parseISO("2028-02-29"), 1).toISOString().slice(0, 10), "2029-02-28");
check("monthsBetween 14 Mar 27 → 14 Mar 31", monthsBetween(parseISO("2027-03-14"), parseISO("2031-03-14")), 48, 0);
check("monthsBetween 31 Jan → 28 Feb", monthsBetween(parseISO("2027-01-31"), parseISO("2027-02-28")), 1, 0);
check("addMonths 31 Jan + 1", addMonths(parseISO("2027-01-31"), 1).toISOString().slice(0, 10), "2027-02-28");

console.log("— Unit: loan.js / returns.js");
check("PMT 900k 2.6% 25y", pmt(0.026 / 12, 300, 900000), 4083.0, 0.5);
check("FV after full tenure ≈ 0", balanceAfter(0.03 / 12, 360, pmt(0.03 / 12, 360, 500000), 500000), 0, 1e-6);
check("RATE back-solve round-trip", rateFromPayment(240, pmt(0.035 / 12, 240, 400000), 400000) * 12, 0.035, 1e-10);
const sch = schedule({ principal: 100000, tenureMonths: 12, repriceMonth: 12, months: 12, p1: { mode: "rate", rate: 0.03 }, p2: { mode: "rate", rate: 0.03 } });
check("Schedule clears to 0 at tenure end", sch.rows[11].closing, 0, 1e-6);
check("XIRR simple 10%", xirr([{ date: parseISO("2020-01-01"), amount: -1000 }, { date: parseISO("2021-01-01"), amount: 1100 }]), 0.1 * 365 / 366 > 0 ? Math.pow(1.1, 365 / 366) - 1 : 0, 1e-9);
check("XIRR negative return", xirr([{ date: parseISO("2020-01-01"), amount: -1000 }, { date: parseISO("2020-12-31"), amount: 900 }]), -0.1, 1e-9);
check("CAGR doubling in 4y", cagr(2, 1, 4), Math.pow(2, 0.25) - 1, 1e-12);

console.log("— Example defaults (neutral values shipped in the public app)");
const ex = compute(EXAMPLE);
const EXPECT = {
  // Hand-checkable: sale = (1,200 + 60 × 4 × 1461/1461) psf × 1,000 sq ft ≈ 1,440,000 (n = 1461/365.25 = 4.0)
  P1: 1440000.00,
  agent: 31392.00,          // 1,440,000 × 2% × 1.09
  bsdCalc: 32600,
  cashPurchase: 145100.00,  // 60,000 + 32,600 + 2,500 + 50,000
  ptAnnual: 1120.00,        // OO, AV 40,000
};
check("Example sale price", ex.P1, EXPECT.P1, S1);
check("Example agent + GST", ex.agent, EXPECT.agent, S1);
check("Example BSD (tier formula = entered)", ex.bsdCalc, EXPECT.bsdCalc, 0);
check("Example cash at purchase", ex.cashPurchase, EXPECT.cashPurchase, S1);
check("Example property tax / yr", ex.ptAnnual, EXPECT.ptAnnual, 1e-9);
check("Example SSD (completion proxy, exactly 4 years)", ex.ssd.amount, 0, 0);
check("Example SSD chip amber (OTP dates blank)", ex.ssd.status, "amber");
check("Example funding balances (no warning)", ex.warnings.length, 0, 0);
// Model outputs pinned at v1.0.0 (regression):
const EX_PIN = { L1: 794749.42, cpfRefund: 399313.92, cashInHand: 212044.66, totalCash: 240780.00, netProfit: -28735.34, xirr: -0.0394, priceCagr: 0.0466, cashCagr: -0.0313, breakEven: 1469376 };
// Independent closed-form loan check: 900k, 2.6% for 24 months, then 3.0% on the remaining 276 months (instalments in cents).
{ const p1 = Math.round(pmt(0.026 / 12, 300, 900000) * 100) / 100, b24 = balanceAfter(0.026 / 12, 24, p1, 900000);
  const p2 = Math.round(pmt(0.03 / 12, 276, b24) * 100) / 100;
  check("Example loan at sale = closed-form FV", ex.loan.L1, balanceAfter(0.03 / 12, 24, p2, b24), 1e-6);
  check("Total cash invested by hand (145,100 + 1,500×48 + 400×48 + 1,120×4)", ex.totalCash, 145100 + 72000 + 19200 + 4480, 1e-6); }
check("Example loan at sale", ex.loan.L1, EX_PIN.L1, S1);
check("Example CPF refund", ex.cpf.refund, EX_PIN.cpfRefund, S1);
check("Example cash in hand", ex.cashInHand, EX_PIN.cashInHand, S1);
check("Example total cash invested", ex.totalCash, EX_PIN.totalCash, S1);
check("Example net cash profit", ex.netProfit, EX_PIN.netProfit, S1);
check("Example XIRR", ex.xirr, EX_PIN.xirr, 0.0001);
check("Example price CAGR", ex.priceCagr, EX_PIN.priceCagr, 0.0001);
check("Example cash CAGR", ex.cashCagr, EX_PIN.cashCagr, 0.0001);
check("Example break-even", breakEven(EXAMPLE), EX_PIN.breakEven, 5);
check("Example: profit at break-even ≈ 0", compute(EXAMPLE, { salePrice: breakEven(EXAMPLE) }).netProfit, 0, S1);
check("Identity: cash in hand = sale − agent − legal − SSD − loan − CPF", ex.cashInHand, ex.P1 - ex.agent - ex.saleLegal - ex.ssd.amount - ex.loan.L1 - ex.cpf.refund, 1e-6);
check("Identity: net wealth change = profit + CPF interest", ex.netWealthChange, ex.netProfit + ex.cpf.interest, 1e-6);
check("Identity: XIRR flows sum = profit", ex.flows.reduce((s, f) => s + f.amount, 0), ex.netProfit, 1e-6);
check("Year table rows", yearly(ex).length, 4, 0);
check("Sensitivity rows (5 + break-even)", sensitivity(EXAMPLE).length, 6, 0);
check("MCST quarterly total = monthly × months", ex.totals.mcst, 400 * 48, 1e-6);
check("Tax paid each January (4 in hold)", ex.months.filter((m) => m.tax > 0).length, 4, 0);
const exCagr = compute({ ...EXAMPLE, exitMode: "cagr", priceCagr: 4 });
check("Exit by CAGR 4% over 4y", exCagr.P1, 1200000 * Math.pow(1.04, 4), S1);
const exPrice = compute({ ...EXAMPLE, exitMode: "price", salePrice: 1500000 });
check("Exit by sale price", exPrice.P1, 1500000, 0);
const early = compute({ ...EXAMPLE, compSell: "2029-05-01" });
check("SSD 4% booked when sold in year 3→4 window", early.ssd.amount > 0 && early.ssd.status, "red");
const part = compute({ ...EXAMPLE, compSell: "2030-06-20" });
check("Part-month stub handled (19 days)", part.hold.stubDays, 19, 0);
check("Stub: flows still sum to profit", part.flows.reduce((s, f) => s + f.amount, 0), part.netProfit, 1e-6);
const rt = fromScenario(JSON.parse(JSON.stringify(toScenario(EXAMPLE, "1.0.0"))));
check("Scenario export → import round-trip", JSON.stringify(rt) === JSON.stringify(compute(EXAMPLE).inputs), true);
check("CSV has header + t0 + 48 months", toCSV(ex).trim().split("\n").length, 50, 0);

console.log("— Spec §2.6 regression (private scenario + targets, both outside the repo)");
const path = process.env.SCENARIO || "/workspace/steve/property-calculator/my-scenario.json";
const expPath = process.env.SCENARIO_EXPECTED || path.replace(/\.json$/, ".expected.json");
if (!fs.existsSync(path) || !fs.existsSync(expPath)) {
  skipped++;
  console.log(`SKIP  §2.6 regression: need ${path} and ${expPath} (set SCENARIO / SCENARIO_EXPECTED). Real figures are never stored in this repo.`);
} else {
  const inp = fromScenario(JSON.parse(fs.readFileSync(path, "utf8")));
  const E = JSON.parse(fs.readFileSync(expPath, "utf8"));
  const wb = { ...inp, ...(E.timingOverride || {}) }; // reference workbook's payment timing
  const r = compute(wb), rDef = compute(inp);
  const got = { salePrice: r.P1, loanAtSale: r.loan.L1, agent: r.agent, ssd: r.ssd.amount, cpfRefund: r.cpf.refund, cashInHand: r.cashInHand, totalCash: r.totalCash, netProfit: r.netProfit, breakEven: breakEven(wb), priceCagr: r.priceCagr, cashCagr: r.cashCagr, xirr: r.xirr };
  for (const [k, w] of Object.entries(E.money)) check(`§2.6 ${k}`, got[k], w, k === "breakEven" ? 5 : S1);
  for (const [k, w] of Object.entries(E.rates)) check(`§2.6 ${k}`, got[k], w, PP);
  check("App-default timing (Jan tax, quarterly MCST): totals unchanged", rDef.netProfit, r.netProfit, 1e-6);
  console.log(`INFO  XIRR, reference timing: ${(r.xirr * 100).toFixed(4)}%   app-default timing (tax each January, MCST quarterly in advance): ${(rDef.xirr * 100).toFixed(4)}%`);
  if (E.workbookFlows && fs.existsSync(E.workbookFlows)) {
    const W = JSON.parse(fs.readFileSync(E.workbookFlows, "utf8"));
    const wx = xirr(W.flows.map(([d, a]) => ({ date: parseISO(d), amount: a })));
    check("xirr() on the workbook's own flows = LibreOffice XIRR", wx, W.xirr, 1e-9);
    check("Our dated flows vs workbook flows (max |Δ| S$)", Math.max(...W.flows.map(([, a], i) => Math.abs(a - r.flows[i].amount))), 0, S1);
    check("Same dates as workbook flows", W.flows.every(([d], i) => r.flows[i].date.toISOString().slice(0, 10) === d), true);
  }
}

console.log(`\n${pass} passed, ${fail} failed${skipped ? `, ${skipped} skipped` : ""}`);
process.exit(fail ? 1 : 0);
