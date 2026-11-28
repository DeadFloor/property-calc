/* model.js — the full sale model. Pure: inputs in, results out. No DOM.
   Percent inputs are stored as percent numbers (1.5 = 1.5%). Money in S$ doubles; rounding only
   where IRAS (BSD/SSD: down to S$1) or the bank (instalments: cents) rounds. */
import { bsd, propertyTax, ssdRate, ssdAmount, PT_REBATE_2026 } from "./rates.js";
import { parseISO, addMonths, addYears, daysBetween, monthsBetween } from "./dates.js";
import { schedule } from "./loan.js";
import { lumpRefund, mortgageRefund } from "./cpf.js";
import { xirr, cagr, bisect } from "./returns.js";
import { budget as budgetFn } from "./budget.js";

/* Neutral EXAMPLE values — not anyone's real property. Import a scenario file for real figures. */
export const EXAMPLE = Object.freeze({
  label: "Example 3-bed condo (example values)",
  area: 1000,
  price: 1200000,
  otpBuy: "",
  compBuy: "2026-06-01",
  cashDP: 60000,
  cpfDP: 240000,
  bsdCash: 32600,
  bsdCpf: 0,
  absdCash: 0,
  absdCpf: 0,
  legalBuy: 2500,
  reno: 50000,
  otherBuy: 0,
  loan: 900000,
  tenureYears: 25,
  repriceMonth: 24,
  mode1: "rate",
  rate1: 2.6,
  inst1: "",
  mode2: "rate",
  rate2: 3.0,
  inst2: "",
  cashShare: 1500,
  cashShare2: "",
  cpfRate: 2.5,
  cpfOther: 0,
  occupancy: "oo",
  av: 40000,
  ptOverride: "",
  ptTiming: "jan",
  rebate2026: false,
  mcst: 400,
  mcstFreq: "quarterly",
  otherHold: 0,
  rent: 0,
  vacancy: 0,
  rentTaxPct: 0,
  exitMode: "psf",
  psfGain: 60,
  salePrice: 1440000,
  priceCagr: 4,
  otpSell: "",
  compSell: "2030-06-01",
  agentPct: 2,
  gst: 9,
  legalSell: 2500,
  otherSell: 0,
  mvSale: "",
  budgetP1: 2000000,
  budgetP2: 2500000,
  budgetP3: 3000000,
  budgetLtv: 75,
  budgetLegal: 3000,
});

export const INPUT_KEYS = Object.keys(EXAMPLE);
const TEXT_KEYS = new Set(["label", "otpBuy", "compBuy", "otpSell", "compSell", "mode1", "mode2", "occupancy", "ptTiming", "mcstFreq", "exitMode"]);
const BOOL_KEYS = new Set(["rebate2026"]);
const OPTIONAL_NUM = new Set(["inst1", "inst2", "cashShare2", "ptOverride", "mvSale", "budgetP1", "budgetP2", "budgetP3"]);
const ENUMS = { mode1: ["rate", "instalment"], mode2: ["rate", "instalment"], occupancy: ["oo", "noo"], ptTiming: ["jan", "anniv"], mcstFreq: ["quarterly", "monthly"], exitMode: ["psf", "price", "cagr"] };

export function num(v) {
  if (typeof v === "number") return isFinite(v) ? v : NaN;
  if (v === null || v === undefined) return NaN;
  const s = String(v).replace(/[,\s$S]/g, "").replace(/%$/, "");
  if (s === "") return NaN;
  const n = Number(s);
  return isFinite(n) ? n : NaN;
}

/* Fill gaps from EXAMPLE and coerce types. Unknown keys are dropped. */
export function normalise(raw) {
  const o = {};
  for (const k of INPUT_KEYS) {
    const v = raw && Object.prototype.hasOwnProperty.call(raw, k) ? raw[k] : EXAMPLE[k];
    if (TEXT_KEYS.has(k)) {
      o[k] = v == null ? "" : String(v);
      if (ENUMS[k] && !ENUMS[k].includes(o[k])) o[k] = EXAMPLE[k];
    } else if (BOOL_KEYS.has(k)) o[k] = v === true || v === "true";
    else if (OPTIONAL_NUM.has(k)) o[k] = v === "" || v == null ? "" : num(v);
    else o[k] = num(v);
  }
  return o;
}

const z = (x) => (isFinite(x) ? x : 0);

/* Main entry. `over` lets the sensitivity/break-even code force a sale price. */
export function compute(rawInputs, over = {}) {
  const I = normalise(rawInputs);
  const errors = [], warnings = [];
  const buy = parseISO(I.compBuy), sell = parseISO(I.compSell);
  if (!buy) errors.push("Enter a purchase completion date.");
  if (!sell) errors.push("Enter a sale completion date.");
  if (buy && sell && sell <= buy) errors.push("Sale completion must be after purchase completion.");
  if (!(I.price > 0)) errors.push("Enter a purchase price above 0.");
  if (!(I.area > 0)) errors.push("Enter a floor area above 0.");
  if (!(I.tenureYears > 0)) errors.push("Enter a loan tenure above 0.");
  if (errors.length) return { ok: false, errors, warnings, inputs: I };

  const P0 = I.price, area = I.area;
  const days = daysBetween(buy, sell);
  const n = days / 365.25; // hold in years
  const N = monthsBetween(buy, sell); // whole months on the grid
  const lastGrid = addMonths(buy, N);
  const stubDays = daysBetween(lastGrid, sell);
  const stubYears = stubDays / 365.25;

  // ---- exit price
  let P1, exitMode = over.salePrice != null ? "price" : I.exitMode;
  if (over.salePrice != null) P1 = over.salePrice;
  else if (exitMode === "price") P1 = z(I.salePrice);
  else if (exitMode === "cagr") P1 = P0 * Math.pow(1 + z(I.priceCagr) / 100, n);
  else P1 = (P0 / area + z(I.psfGain) * n) * area;
  const valueAt = (t /* months */) => {
    if (t >= N && stubDays === 0) return P1;
    if (exitMode === "psf") return P0 + z(I.psfGain) * area * (t / 12);
    if (exitMode === "cagr") return P0 * Math.pow(1 + z(I.priceCagr) / 100, t / 12);
    const T = N + stubDays / 30.4375;
    return P1 > 0 ? P0 * Math.pow(P1 / P0, t / T) : P0;
  };

  // ---- loan
  const tenureMonths = Math.round(I.tenureYears * 12);
  const repriceMonth = Math.max(0, Math.round(z(I.repriceMonth)));
  const L0 = Math.max(0, z(I.loan));
  const sch = schedule({
    principal: L0, tenureMonths, repriceMonth, months: N,
    p1: { mode: I.mode1, rate: z(I.rate1) / 100, instalment: z(I.inst1) },
    p2: { mode: I.mode2, rate: z(I.rate2) / 100, instalment: z(I.inst2) },
  });
  if (L0 > 0 && I.mode1 === "instalment" && !(I.inst1 > 0)) warnings.push("The monthly instalment before the rate changes is blank — enter it or switch to a rate.");
  if (L0 > 0 && I.mode2 === "instalment" && !(I.inst2 > 0) && N > repriceMonth) warnings.push("The monthly instalment after the rate changes is blank — enter it or switch to a rate.");
  const balN = N > 0 ? sch.rows[N - 1].closing : L0;
  const rateAtSale = N + 1 <= repriceMonth ? sch.r1 : sch.r2;
  const L1 = balN + balN * z(rateAtSale) * stubDays / 365; // accrued interest for a part-month stub

  // ---- property tax per year
  const ptAnnual = I.ptOverride !== "" && isFinite(I.ptOverride) ? I.ptOverride : propertyTax(z(I.av), I.occupancy);
  const ptForYear = (year) => {
    let t = ptAnnual;
    if (I.rebate2026 && I.occupancy === "oo" && year === PT_REBATE_2026.year) t -= Math.min(PT_REBATE_2026.cap, t * PT_REBATE_2026.rate);
    return t;
  };

  // ---- months
  const cs1 = z(I.cashShare), cs2 = I.cashShare2 === "" || !isFinite(I.cashShare2) ? cs1 : I.cashShare2;
  const rentNet = z(I.rent) * (1 - z(I.vacancy) / 12) * (1 - z(I.rentTaxPct) / 100);
  const months = [];
  let shortfallWarned = false;
  for (let m = 1; m <= N; m++) {
    const r = sch.rows[m - 1];
    const date = addMonths(buy, m);
    const share = m <= repriceMonth ? cs1 : cs2;
    const cashMtg = Math.min(share, r.instalment);
    if (share > r.instalment + 0.005 && r.instalment > 0 && !shortfallWarned) { shortfallWarned = true; warnings.push("The cash paid per instalment is more than the instalment itself; it is capped at the instalment."); }
    const cpfMtg = r.instalment - cashMtg;
    let mcst = 0;
    if (I.mcstFreq === "monthly") mcst = z(I.mcst);
    else if ((m - 1) % 3 === 0) mcst = z(I.mcst) * Math.min(3, N - m + 1);
    let tax = 0;
    if (I.ptTiming === "jan") { if (date.getUTCMonth() === 0) tax = ptForYear(date.getUTCFullYear()); }
    else if (m % 12 === 0) tax = ptForYear(date.getUTCFullYear());
    else if (m === N && stubDays === 0 && N % 12 !== 0) tax = ptForYear(date.getUTCFullYear()) * (N % 12) / 12;
    const other = z(I.otherHold);
    const net = -(cashMtg + mcst + tax + other) + rentNet;
    months.push({ m, date, ...r, cashMtg, cpfMtg, mcst, tax, other, rent: rentNet, net, value: valueAt(m), equity: valueAt(m) - r.closing });
  }
  // part-month stub after the last grid date: pro-rated running costs, tax if anniversary mode
  let stub = null;
  if (stubDays > 0) {
    const f = stubDays / 30.4375;
    const mcst = z(I.mcst) * f, other = z(I.otherHold) * f, rent = rentNet * f;
    let tax = 0;
    if (I.ptTiming === "anniv") tax = ptForYear(sell.getUTCFullYear()) * (((N % 12) + f) / 12);
    if (I.ptTiming === "jan" && sell.getUTCMonth() === 0 && lastGrid.getUTCMonth() !== 0) tax = ptForYear(sell.getUTCFullYear());
    stub = { days: stubDays, date: sell, mcst, other, rent, tax, net: -(mcst + other + tax) + rent };
  }

  // ---- SSD
  const otpBuy = parseISO(I.otpBuy), otpSell = parseISO(I.otpSell);
  const datesKnown = !!(otpBuy && otpSell);
  const acq = otpBuy || buy, sd = otpSell || sell;
  const ssdBase = Math.max(P1, I.mvSale !== "" && isFinite(I.mvSale) ? I.mvSale : P1);
  const rate = ssdRate(acq, sd, addYears);
  const SSD = ssdAmount(rate, ssdBase);
  const ann4 = addYears(acq, 4);
  const daysToAnn4 = daysBetween(ann4, sd); // >=0 means on/after the 4th anniversary
  const riskAmount = ssdAmount(0.04, ssdBase);
  let ssdStatus;
  if (SSD > 0) ssdStatus = "red";
  else if (!datesKnown || daysToAnn4 < 30) ssdStatus = "amber";
  else ssdStatus = "green";

  // ---- sale side
  const agent = P1 * z(I.agentPct) / 100 * (1 + z(I.gst) / 100);
  const saleLegal = z(I.legalSell) + z(I.otherSell);
  const gross = P1 - agent - saleLegal - SSD - L1;

  // ---- CPF
  const cpfLump = z(I.cpfDP) + z(I.bsdCpf) + z(I.absdCpf) + z(I.cpfOther);
  const cpfLumpRefund = lumpRefund(cpfLump, z(I.cpfRate) / 100, n);
  const mtg = mortgageRefund(months.map((x) => ({ m: x.m, amount: x.cpfMtg })), z(I.cpfRate) / 100, N, stubYears);
  const cpfRefund = cpfLumpRefund + mtg.fv;
  const cpfPrincipal = cpfLump + mtg.principal;
  const cpfInterest = cpfRefund - cpfPrincipal;

  const cashInHand = gross - cpfRefund;

  // ---- cash invested
  const cashPurchase = z(I.cashDP) + z(I.bsdCash) + z(I.absdCash) + z(I.legalBuy) + z(I.reno) + z(I.otherBuy);
  const sum = (k) => months.reduce((s, x) => s + x[k], 0) + (stub && k in stub ? stub[k] : 0);
  const tot = { cashMtg: sum("cashMtg"), cpfMtg: sum("cpfMtg"), mcst: sum("mcst"), tax: sum("tax"), other: sum("other"), rent: sum("rent"), interest: sum("interest"), instalments: sum("instalment") };
  const cashHolding = tot.cashMtg + tot.mcst + tot.tax + tot.other - tot.rent;
  const totalCash = cashPurchase + cashHolding;
  const netProfit = cashInHand - totalCash;

  // ---- dated flows (XIRR)
  const flows = [{ date: buy, amount: -cashPurchase, what: "Cash at purchase" }];
  months.forEach((x, i) => flows.push({ date: x.date, amount: x.net + (i === N - 1 && !stub ? cashInHand : 0), what: i === N - 1 && !stub ? "Holding costs + cash in hand at sale" : "Holding costs" }));
  if (stub) flows.push({ date: sell, amount: stub.net + cashInHand, what: "Part-month costs + cash in hand at sale" });
  if (N === 0 && !stub) flows.push({ date: sell, amount: cashInHand, what: "Cash in hand at sale" });
  const XIRR = xirr(flows);

  const components = [
    { key: "cashDP", label: "Cash towards the purchase price", amount: z(I.cashDP) },
    { key: "bsdCash", label: "Buyer's Stamp Duty paid in cash", amount: z(I.bsdCash) },
    { key: "absdCash", label: "Additional Buyer's Stamp Duty paid in cash", amount: z(I.absdCash) },
    { key: "legalBuy", label: "Legal fees when buying", amount: z(I.legalBuy) },
    { key: "reno", label: "Renovation and furniture", amount: z(I.reno) },
    { key: "otherBuy", label: "Other purchase costs", amount: z(I.otherBuy) },
    { key: "cashMtg", label: "Mortgage instalments paid in cash (whole hold, interest included)", amount: tot.cashMtg },
    { key: "mcst", label: "Maintenance fees", amount: tot.mcst },
    { key: "tax", label: "Property tax", amount: tot.tax },
    { key: "other", label: "Other holding costs", amount: tot.other },
    { key: "rent", label: "Less: rent received", amount: -tot.rent },
  ];
  const endingWealth = cashInHand + cpfRefund;
  const capitalDeployed = totalCash + cpfPrincipal;

  // ---- checks
  const bsdCalc = bsd(Math.max(P0, 0));
  const bsdEntered = z(I.bsdCash) + z(I.bsdCpf);
  if (Math.abs(bsdEntered - bsdCalc) >= 1) warnings.push(`Buyer\'s Stamp Duty entered (S$${fmt0(bsdEntered)}) differs from the IRAS tier calculation (S$${fmt0(bsdCalc)}).`);
  const fundingGap = z(I.cashDP) + z(I.cpfDP) + L0 - P0;
  if (Math.abs(fundingGap) >= 1) warnings.push(`Cash + CPF + loan towards the price is S$${fmt0(Math.abs(fundingGap))} ${fundingGap > 0 ? "more" : "less"} than the purchase price. Check that “cash towards the price” leaves out stamp duty, legal fees and renovation.`);
  if (L0 > 0 && N > 0 && sch.rows[N - 1].closing <= 0) warnings.push("The loan is fully repaid before the sale.");
  if (P1 <= 0) warnings.push("The sale price is 0 or less.");

  return {
    ok: true, errors, warnings, inputs: I,
    hold: { days, years: n, months: N, stubDays, buy, sell },
    P0, P1, exitMode, entryPsf: P0 / area, exitPsf: P1 / area,
    loan: { L0, L1, r1: sch.r1, r2: sch.r2, pmt1: sch.pmt1, pmt2: sch.pmt2, balAtReprice: sch.balAtReprice, repriceMonth, tenureMonths },
    ptAnnual, agent, saleLegal,
    ssd: { amount: SSD, rate, datesKnown, acq, sale: sd, ann4, daysToAnn4, riskAmount, status: ssdStatus, base: ssdBase },
    cpf: { lump: cpfLump, lumpRefund: cpfLumpRefund, mortgageRefund: mtg.fv, mortgagePrincipal: mtg.principal, refund: cpfRefund, principal: cpfPrincipal, interest: cpfInterest },
    gross, cashInHand, cashPurchase, cashHolding, totalCash, netProfit, totals: tot,
    xirr: XIRR,
    priceCagr: cagr(P1, P0, n),
    cashCagr: cashInHand > 0 ? cagr(cashInHand, totalCash, n) : NaN,
    simpleAvg: totalCash !== 0 ? netProfit / totalCash / n : NaN,
    endingWealth, capitalDeployed, netWealthChange: endingWealth - capitalDeployed,
    equityCagr: cagr(endingWealth, capitalDeployed, n),
    bsdCalc, bsdEntered, fundingGap,
    components, budget: budgetFn(cashInHand + cpfRefund, I),
    months, stub, flows,
  };
}

function fmt0(x) { return Math.round(x).toLocaleString("en-SG"); }

/* Break-even sale price: net cash profit = 0. */
export function breakEven(raw) {
  const base = compute(raw);
  if (!base.ok) return NaN;
  return bisect((p) => compute(raw, { salePrice: p }).netProfit, 0, Math.max(base.P0 * 2, 1));
}

/* Sale price −10/−5/0/+5/+10% plus break-even row. */
export function sensitivity(raw, steps = [-0.10, -0.05, 0, 0.05, 0.10]) {
  const base = compute(raw);
  if (!base.ok) return [];
  const rows = steps.map((s) => {
    const r = compute(raw, { salePrice: base.P1 * (1 + s) });
    return { label: s === 0 ? "Base" : `${s > 0 ? "+" : "−"}${Math.abs(s * 100)}%`, step: s, price: r.P1, cashInHand: r.cashInHand, netProfit: r.netProfit, xirr: r.xirr };
  });
  const be = breakEven(raw);
  if (isFinite(be)) {
    const r = compute(raw, { salePrice: be });
    rows.push({ label: "Break-even", breakEven: true, price: be, cashInHand: r.cashInHand, netProfit: r.netProfit, xirr: r.xirr });
  }
  return rows.sort((a, b) => a.price - b.price);
}

/* Year-by-year summary from the monthly rows. */
export function yearly(res) {
  const out = [];
  const ms = res.months;
  for (let y = 0; y * 12 < ms.length; y++) {
    const chunk = ms.slice(y * 12, y * 12 + 12);
    const last = chunk[chunk.length - 1];
    const s = (k) => chunk.reduce((a, x) => a + x[k], 0);
    out.push({ year: y + 1, months: chunk.length, endDate: last.date, value: last.value, loan: last.closing, equity: last.value - last.closing, cashMtg: s("cashMtg"), cpfMtg: s("cpfMtg"), interest: s("interest"), principal: s("principal"), mcst: s("mcst") + s("other"), tax: s("tax"), rent: s("rent"), cashOut: -s("net") });
  }
  return out;
}

/* Scenario file (same format for export, import and my-scenario.json). */
export const SCENARIO_APP = "property-calc";
export function toScenario(inputs, version) {
  return { app: SCENARIO_APP, schema: 1, version, savedAt: new Date().toISOString(), inputs: normalise(inputs) };
}
export function fromScenario(obj) {
  if (!obj || typeof obj !== "object") throw new Error("Not a scenario file.");
  const inputs = obj.app === SCENARIO_APP && obj.inputs ? obj.inputs : null;
  if (!inputs) throw new Error("This file is not a property-calc scenario.");
  return normalise(inputs);
}

/* CSV of monthly cash flows. */
export function toCSV(res) {
  const head = ["Month", "Date", "Loan at start of month (S$)", "Interest rate (% a year)", "Instalment (S$)", "Interest part (S$)", "Loan repaid part (S$)", "Loan at end of month (S$)", "Mortgage paid in cash (S$)", "Mortgage paid from CPF (S$)", "Maintenance fees (S$)", "Property tax (S$)", "Other holding costs (S$)", "Rent received (S$)", "Your cash flow (S$, negative = you pay)", "Estimated property value (S$)", "Equity = value minus loan (S$)"];
  const f = (x) => (typeof x === "number" ? (Math.round(x * 100) / 100).toFixed(2) : x);
  const iso = (d) => d.toISOString().slice(0, 10);
  const lines = [head.join(",")];
  lines.push(["0", iso(res.hold.buy), f(res.loan.L0), "", "", "", "", f(res.loan.L0), "", "", "", "", "", "", f(res.flows[0].amount), f(res.P0), f(res.P0 - res.loan.L0)].join(","));
  res.months.forEach((x, i) => {
    lines.push([x.m, iso(x.date), f(x.opening), (x.rate * 100).toFixed(4), f(x.instalment), f(x.interest), f(x.principal), f(x.closing), f(x.cashMtg), f(x.cpfMtg), f(x.mcst), f(x.tax), f(x.other), f(x.rent), f(res.flows[i + 1].amount), f(x.value), f(x.equity)].join(","));
  });
  if (res.stub) lines.push(["stub", iso(res.stub.date), "", "", "", "", "", f(res.loan.L1), "", "", f(res.stub.mcst), f(res.stub.tax), f(res.stub.other), f(res.stub.rent), f(res.flows[res.flows.length - 1].amount), f(res.P1), f(res.P1 - res.loan.L1)].join(","));
  return lines.join("\n") + "\n";
}
