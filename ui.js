/* ui.js — DOM wiring. All maths lives in model.js and friends. */
import { EXAMPLE, compute, normalise, sensitivity, yearly, toScenario, fromScenario, toCSV, num } from "./model.js";
import { fmtDate } from "./dates.js";
import { bsd } from "./rates.js";
import { lineChart, waterfall } from "./charts.js";

const VERSION = self.APP_VERSION || "dev";
const LS_KEY = "propcalc.v1";
const $ = (id) => document.getElementById(id);

/* ---------- formatting ---------- */
const nf0 = new Intl.NumberFormat("en-SG", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MINUS = "−";
function money(x, dp = 0) {
  if (!isFinite(x)) return "—";
  const r = dp ? Math.round(x * 100) / 100 : Math.round(x);
  const s = (dp ? nf2 : nf0).format(Math.abs(r));
  return (r < 0 ? MINUS : "") + "S$" + s;
}
function pct(x, dp = 2) {
  if (!isFinite(x)) return "—";
  const v = x * 100, r = Number(v.toFixed(dp));
  return (r < 0 ? MINUS : r > 0 ? "+" : "") + Math.abs(r).toFixed(dp) + "%";
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const signCls = (x) => (x < 0 ? "neg" : x > 0 ? "pos" : "");

/* ---------- field definitions ---------- */
const F = (k, label, o = {}) => ({ k, label, type: "num", ...o });
const GROUPS = [
  {
    id: "key", title: "Key inputs", open: true, fields: [
      F("exitMode", "Exit price set by", { type: "seg", options: [["price", "Sale price"], ["psf", "psf gain / yr"], ["cagr", "Price CAGR"]] }),
      F("salePrice", "Sale price (S$)", { showIf: (i) => i.exitMode === "price", lever: true }),
      F("psfGain", "psf gain per year (S$ psf / yr)", { showIf: (i) => i.exitMode === "psf", lever: true, hint: "Linear: sale psf = entry psf + gain × years held" }),
      F("priceCagr", "Price CAGR (% p.a.)", { showIf: (i) => i.exitMode === "cagr", lever: true }),
      F("compBuy", "Purchase completion", { type: "date", hint: "Starts the loan and holding-cost clock. Monthly cash flows fall on this day of each month." }),
      F("compSell", "Sale completion", { type: "date", lever: true }),
      F("otpBuy", "Purchase OTP / S&P date (SSD start)", { type: "date", optional: true, hint: "Blank = unknown. SSD counts from OTP/S&P, not completion." }),
      F("otpSell", "Sale OTP / S&P date (SSD end)", { type: "date", optional: true, hint: "Blank = unknown." }),
      F("rate1", "Interest rate before repricing (% p.a.)", { showIf: (i) => i.mode1 === "rate" }),
      F("mode2", "After repricing, use", { type: "seg", options: [["rate", "A rate"], ["instalment", "An instalment"]] }),
      F("rate2", "Interest rate after repricing (% p.a.)", { showIf: (i) => i.mode2 === "rate" }),
      F("inst2", "Monthly instalment after repricing (S$)", { showIf: (i) => i.mode2 === "instalment", hint: "Rate is back-solved from this payment and the remaining tenure." }),
      F("agentPct", "Agent commission (% of sale)", { hint: "GST is added on top (Sale costs)." }),
    ],
  },
  {
    id: "property", title: "Property & purchase", fields: [
      F("label", "Name / unit (label only)", { type: "text" }),
      F("area", "Floor area (sq ft)"),
      F("price", "Purchase price (S$)", { lever: true }),
      F("cashDP", "Cash towards the price (S$)", { hint: "Exclude BSD, legal and renovation — they have their own fields." }),
      F("cpfDP", "CPF towards the price (S$)"),
      F("bsdCash", "Buyer's stamp duty, cash (S$)"),
      F("bsdCpf", "Buyer's stamp duty, CPF (S$)"),
      F("absdCash", "ABSD, cash (S$)", { hint: "0 for a Singapore citizen's first property." }),
      F("absdCpf", "ABSD, CPF (S$)"),
      F("legalBuy", "Purchase legal fees (S$)"),
      F("reno", "Renovation and furniture (S$)"),
      F("otherBuy", "Other purchase costs (S$)", { hint: "Valuation, insurance, caveat, option fee not credited, etc." }),
    ],
  },
  {
    id: "loan", title: "Financing", fields: [
      F("loan", "Loan amount (S$)"),
      F("tenureYears", "Tenure (years)"),
      F("repriceMonth", "Reprices after month", { hint: "e.g. 36 = rate locked for years 1–3." }),
      F("mode1", "Before repricing, use", { type: "seg", options: [["rate", "A rate"], ["instalment", "An instalment"]] }),
      F("inst1", "Monthly instalment before repricing (S$)", { showIf: (i) => i.mode1 === "instalment", hint: "Rate is back-solved over the full tenure." }),
      F("cashShare", "Cash share of each instalment (S$ / month)", { hint: "The rest of the instalment is paid from CPF." }),
      F("cashShare2", "Cash share after repricing (S$ / month)", { optional: true, hint: "Blank = same as before." }),
    ],
  },
  {
    id: "cpf", title: "CPF", fields: [
      F("cpfRate", "CPF OA accrued-interest rate (% p.a.)"),
      F("cpfOther", "Other CPF used at completion (S$)", { hint: "e.g. option fee or fees paid from CPF. Accrues interest from completion." }),
    ],
  },
  {
    id: "hold", title: "Holding costs & rent", fields: [
      F("occupancy", "Occupancy (property-tax table)", { type: "seg", options: [["oo", "Owner-occupier"], ["noo", "Not owner-occupied"]] }),
      F("av", "Annual Value, AV (S$ / year)", { hint: "From the IRAS property-tax notice." }),
      F("ptOverride", "Property tax override (S$ / year)", { optional: true, hint: "Blank = computed from AV." }),
      F("rebate2026", "Apply 2026 owner-occupier rebate (10%, max S$500)", { type: "check" }),
      F("ptTiming", "Property tax paid", { type: "seg", options: [["jan", "Each January"], ["anniv", "Each anniversary"]], hint: "Assumption. 'Each anniversary' matches the reference workbook." }),
      F("mcst", "MCST / maintenance (S$ / month)"),
      F("mcstFreq", "MCST billed", { type: "seg", options: [["quarterly", "Quarterly"], ["monthly", "Monthly"]], hint: "Assumption. Quarterly = 3 months in advance on months 1, 4, 7 …" }),
      F("otherHold", "Other holding costs (S$ / month)"),
      F("rent", "Rent received (S$ / month)"),
      F("vacancy", "Vacancy (months / year)"),
      F("rentTaxPct", "Income tax on rent (%)"),
    ],
  },
  {
    id: "sale", title: "Sale costs", fields: [
      F("gst", "GST on commission (%)"),
      F("legalSell", "Sale legal fees (S$)"),
      F("otherSell", "Other sale costs (S$)", { hint: "Staging, early-repayment penalty, etc." }),
      F("mvSale", "Market value at sale, if higher (S$)", { optional: true, hint: "SSD uses the higher of price and value. Blank = sale price." }),
    ],
  },
];
const FIELDS = GROUPS.flatMap((g) => g.fields);

/* ---------- state ---------- */
let state = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    if (s && s.inputs) return { inputs: normalise(s.inputs), source: s.source || "edited" };
  } catch (e) { /* ignore */ }
  return { inputs: normalise(EXAMPLE), source: "example" };
}
function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ inputs: state.inputs, source: state.source, version: VERSION })); } catch (e) { /* storage full / private mode */ }
}

/* ---------- build form ---------- */
function fieldHTML(f) {
  const id = "f_" + f.k, v = state.inputs[f.k];
  const hint = `<p class="hint" id="h_${f.k}">${esc(f.hint || "")}</p><p class="derived" id="d_${f.k}" aria-live="polite"></p>`;
  if (f.type === "seg") {
    return `<fieldset class="field seg" data-k="${f.k}"><legend>${esc(f.label)}</legend><div class="segs">${f.options.map(([val, lab]) =>
      `<label class="segopt"><input type="radio" name="${id}" value="${val}" ${v === val ? "checked" : ""}><span>${esc(lab)}</span></label>`).join("")}</div>${hint}</fieldset>`;
  }
  if (f.type === "check") {
    return `<div class="field check" data-k="${f.k}"><label class="checkrow"><input type="checkbox" id="${id}" ${v ? "checked" : ""}><span>${esc(f.label)}</span></label>${hint}</div>`;
  }
  const attrs = f.type === "date" ? `type="date"` : f.type === "text" ? `type="text"` : `type="text" inputmode="decimal" spellcheck="false"`;
  const val = v === "" || v == null || (typeof v === "number" && !isFinite(v)) ? "" : String(v);
  return `<div class="field${f.lever ? " lever" : ""}" data-k="${f.k}"><label for="${id}">${esc(f.label)}</label><input ${attrs} id="${id}" value="${esc(val)}" aria-describedby="h_${f.k} d_${f.k}">${hint}</div>`;
}
function buildForm() {
  $("form").innerHTML = GROUPS.map((g) =>
    (g.id === "property" ? `<p class="adv">Advanced</p>` : "") +
    `<details class="group" id="g_${g.id}" ${g.open ? "open" : ""}><summary>${esc(g.title)}</summary><div class="groupbody">${g.fields.map(fieldHTML).join("")}</div></details>`
  ).join("");
  applyVisibility();
}
function applyVisibility() {
  for (const f of FIELDS) {
    if (!f.showIf) continue;
    const el = document.querySelector(`.field[data-k="${f.k}"]`);
    if (el) el.hidden = !f.showIf(state.inputs);
  }
}
function readField(f, target) {
  if (f.type === "seg") return target.value;
  if (f.type === "check") return target.checked;
  if (f.type === "date" || f.type === "text") return target.value;
  const raw = target.value.trim();
  if (raw === "") return f.optional ? "" : NaN;
  return num(raw);
}
function onInput(e) {
  const t = e.target, wrap = t.closest("[data-k]");
  if (!wrap) return;
  const f = FIELDS.find((x) => x.k === wrap.dataset.k);
  const v = readField(f, t);
  if (f.type === "num") t.setAttribute("aria-invalid", (v === "" && f.optional) || isFinite(v) ? "false" : "true");
  state.inputs[f.k] = v;
  state.source = "edited";
  if (f.type === "seg") applyVisibility();
  save();
  schedule();
}
let raf = 0;
function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); }

/* ---------- render ---------- */
let last = null;
function render() {
  const I = state.inputs;
  $("exampleBanner").hidden = state.source !== "example";
  const res = compute(I);
  last = res;
  const errBox = $("errors");
  if (!res.ok) {
    errBox.hidden = false;
    errBox.innerHTML = res.errors.map(esc).join("<br>");
    return;
  }
  errBox.hidden = true;
  const h = res.hold;
  $("subline").textContent = `${I.label || "Unnamed"}${/sq\s*ft/i.test(I.label) ? "" : ` · ${nf0.format(I.area)} sq ft`} · buy ${fmtDate(h.buy)} · sell ${fmtDate(h.sell)}`;
  $("holdBadge").textContent = `Hold ${h.years.toFixed(2)} yrs`;

  setMoney("outProfit", res.netProfit);
  setMoney("outCash", res.cashInHand);
  $("outCashSub").textContent = `Total cash invested ${money(res.totalCash)}`;
  setPct("outXirr", res.xirr);
  setPct("outCashCagr", res.cashCagr, res.cashInHand <= 0 ? "capital not recovered" : null);
  setPct("outPriceCagr", res.priceCagr);
  $("cardProfit").classList.toggle("is-neg", res.netProfit < 0);

  // SSD chip
  const s = res.ssd, chip = $("ssdChip");
  chip.className = "ssd ssd-" + s.status;
  let txt;
  if (s.status === "red") txt = `SSD payable: ${money(s.amount)} (${(s.rate * 100).toFixed(0)}% — sale before the 4th anniversary${s.datesKnown ? "" : ", using completion dates as a proxy"})`;
  else if (!s.datesKnown) txt = `SSD unknown — enter purchase and sale OTP/S&P dates. Year-4 risk: ${money(s.riskAmount)} (4%), not booked`;
  else if (s.daysToAnn4 < 30) txt = `SSD: none due, but the sale OTP is within 30 days of the 4th anniversary (${fmtDate(s.ann4)}). Risk: ${money(s.riskAmount)}`;
  else txt = `SSD: none due — sale OTP is on/after the 4th anniversary (${fmtDate(s.ann4)})`;
  $("ssdText").textContent = txt;

  const w = $("warnings");
  w.hidden = !res.warnings.length;
  w.innerHTML = res.warnings.map((x) => `<li>${esc(x)}</li>`).join("");

  renderDerived(res);
  renderCharts(res);
  renderTables(res);
  renderKv(res);
  renderHow(res);
}
function setMoney(id, x) { const el = $(id); el.textContent = money(x); el.className = "big " + signCls(x); }
function setPct(id, x, alt) { const el = $(id); el.textContent = alt && !isFinite(x) ? alt : pct(x); el.className = signCls(x); }
function setDerived(k, text) { const el = $("d_" + k); if (el) el.textContent = text || ""; }

function renderDerived(r) {
  const I = r.inputs, L = r.loan;
  setDerived("salePrice", `${money(r.exitPsf)} psf · price CAGR ${pct(r.priceCagr)}`);
  setDerived("psfGain", `Sale price ${money(r.P1)} (${money(r.exitPsf)} psf, entry ${money(r.entryPsf)} psf)`);
  setDerived("priceCagr", `Sale price ${money(r.P1)} (${money(r.exitPsf)} psf)`);
  setDerived("compSell", `Hold ${r.hold.years.toFixed(2)} years · ${r.hold.months} months${r.hold.stubDays ? ` + ${r.hold.stubDays} days` : ""}`);
  setDerived("rate1", `Instalment ${money(L.pmt1, 2)} / month (${money(L.pmt1 * 12, 2)} / yr)`);
  setDerived("inst1", `Implied rate ${(L.r1 * 100).toFixed(4)}% p.a.`);
  setDerived("rate2", `Instalment ${money(L.pmt2, 2)} / month on ${money(L.balAtReprice)} after month ${L.repriceMonth}`);
  setDerived("inst2", `Implied rate ${(L.r2 * 100).toFixed(4)}% p.a. on ${money(L.balAtReprice)}`);
  setDerived("bsdCash", `IRAS tiers give ${money(bsd(I.price))} in total (cash + CPF)`);
  setDerived("av", `Property tax ${money(r.ptAnnual, 2)} / year`);
  setDerived("ptOverride", I.ptOverride === "" ? `Using computed ${money(r.ptAnnual, 2)}` : "");
  setDerived("agentPct", `Agent + GST ${money(r.agent, 2)}`);
  setDerived("otpBuy", r.ssd.datesKnown ? `4th anniversary: ${fmtDate(r.ssd.ann4)}` : "");
  setDerived("loan", r.inputs.price > 0 ? `LTV ${(L.L0 / r.inputs.price * 100).toFixed(1)}% · loan at sale ${money(L.L1, 2)}` : "");
  setDerived("cashShare", `CPF pays ${money(Math.max(0, L.pmt1 - I.cashShare), 2)} / month before repricing`);
  setDerived("cpfRate", `CPF refund ${money(r.cpf.refund, 2)}`);
}

function renderCharts(r) {
  const wfEl = $("waterfall"), lcEl = $("lineChart");
  const wpx = Math.max(280, Math.floor(wfEl.clientWidth || 340));
  const steps = [
    { label: "Sale price", value: r.P1, kind: "start" },
    { label: "Agent + GST", value: -r.agent, kind: "cost" },
    { label: "Legal & other sale costs", value: -r.saleLegal, kind: "cost" },
    { label: "SSD", value: -r.ssd.amount, kind: "cost" },
    { label: "Loan repaid (not a cost)", value: -r.loan.L1, kind: "loan" },
    { label: "CPF refund to your OA", value: -r.cpf.refund, kind: "cpf" },
    { label: "Cash in hand", value: r.cashInHand, kind: "total" },
    { label: "Total cash invested", value: -r.totalCash, kind: "cost" },
    { label: "Net cash profit", value: r.netProfit, kind: "total" },
  ];
  wfEl.innerHTML = waterfall(steps, wpx, money);
  const pts = [{ m: 0, value: r.P0, loan: r.loan.L0 }].concat(r.months.map((x) => ({ m: x.m, value: x.value, loan: x.closing })));
  if (r.stub) pts.push({ m: r.hold.months + r.hold.stubDays / 30.4375, value: r.P1, loan: r.loan.L1 });
  lcEl.innerHTML = lineChart(pts, Math.max(280, Math.floor(lcEl.clientWidth || 340)));
}

function renderTables(r) {
  const ys = yearly(r);
  const yt = $("yearTable");
  yt.innerHTML = `<thead><tr><th scope="col">Year</th><th scope="col">Value</th><th scope="col">Loan</th><th scope="col">Equity</th>
    <th scope="col" class="wide">Cash out</th><th scope="col" class="wide">CPF out</th><th scope="col" class="wide">Interest</th><th scope="col" class="wide">Tax</th><th scope="col" class="wide">MCST + other</th><th scope="col" class="wide">Rent</th></tr></thead><tbody>` +
    ys.map((y) => `<tr><th scope="row"><button type="button" class="rowbtn" aria-expanded="false" aria-controls="yx${y.year}">${y.year}${y.months < 12 ? `<small> (${y.months} mo)</small>` : ""}</button><span class="yr">${y.year}${y.months < 12 ? `<small> (${y.months} mo)</small>` : ""}</span></th>
      <td>${money(y.value)}</td><td>${money(y.loan)}</td><td>${money(y.equity)}</td>
      <td class="wide">${money(y.cashOut)}</td><td class="wide">${money(y.cpfMtg)}</td><td class="wide">${money(y.interest)}</td><td class="wide">${money(y.tax)}</td><td class="wide">${money(y.mcst)}</td><td class="wide">${money(y.rent)}</td></tr>
      <tr class="xrow" id="yx${y.year}" hidden><td colspan="4"><dl class="kv kv-tight">
        <div><dt>Cash out (mortgage, MCST, tax, other − rent)</dt><dd>${money(y.cashOut)}</dd></div>
        <div><dt>CPF mortgage</dt><dd>${money(y.cpfMtg)}</dd></div>
        <div><dt>Interest / principal</dt><dd>${money(y.interest)} / ${money(y.principal)}</dd></div>
        <div><dt>Property tax</dt><dd>${money(y.tax)}</dd></div>
        <div><dt>MCST + other</dt><dd>${money(y.mcst)}</dd></div>
        <div><dt>Rent (net)</dt><dd>${money(y.rent)}</dd></div></dl></td></tr>`).join("") + "</tbody>";

  if (!$("monthlyWrap").hidden) renderMonthly(r);

  const rows = sensitivity(r.inputs);
  $("sensTable").innerHTML = `<thead><tr><th scope="col">Sale price</th><th scope="col">Cash in hand</th><th scope="col">Net profit</th><th scope="col">XIRR</th></tr></thead><tbody>` +
    rows.map((x) => `<tr class="${x.breakEven ? "be" : x.step === 0 ? "base" : ""}"><th scope="row"><small>${esc(x.label)}</small>${money(x.price)}</th><td>${money(x.cashInHand)}</td><td class="${signCls(Math.round(x.netProfit))}">${money(x.netProfit)}</td><td>${pct(x.xirr)}</td></tr>`).join("") + "</tbody>";
}
function renderMonthly(r) {
  const head = ["Month", "Loan", "Cash flow", "Equity", "Instalment", "Interest", "Cash mtg", "CPF mtg", "MCST", "Tax", "Rent"];
  const wide = (i) => (i >= 4 ? ' class="wide"' : "");
  const blanks = '<td class="wide"></td>'.repeat(7);
  let html = `<thead><tr>${head.map((h, i) => `<th scope="col"${wide(i)}>${h}</th>`).join("")}</tr></thead><tbody>`;
  html += `<tr><th scope="row">0<small>${fmtDate(r.hold.buy)}</small></th><td>${money(r.loan.L0)}</td><td class="neg">${money(r.flows[0].amount)}</td><td>${money(r.P0 - r.loan.L0)}</td>${blanks}</tr>`;
  r.months.forEach((x, i) => {
    const cf = r.flows[i + 1].amount;
    html += `<tr><th scope="row">${x.m}<small>${fmtDate(x.date)}</small></th><td>${money(x.closing)}</td><td class="${signCls(cf)}">${money(cf)}</td><td>${money(x.equity)}</td>
      <td class="wide">${money(x.instalment)}</td><td class="wide">${money(x.interest)}</td><td class="wide">${money(x.cashMtg)}</td><td class="wide">${money(x.cpfMtg)}</td><td class="wide">${money(x.mcst)}</td><td class="wide">${money(x.tax)}</td><td class="wide">${money(x.rent)}</td></tr>`;
  });
  if (r.stub) { const cf = r.flows[r.flows.length - 1].amount; html += `<tr><th scope="row">+${r.stub.days}d<small>${fmtDate(r.stub.date)}</small></th><td>${money(r.loan.L1)}</td><td class="${signCls(cf)}">${money(cf)}</td><td>${money(r.P1 - r.loan.L1)}</td>${blanks}</tr>`; }
  $("monthTable").innerHTML = html + "</tbody>";
}
function kv(rows) { return rows.map(([k, v, cls]) => `<div><dt>${esc(k)}</dt><dd class="${cls || ""}">${v}</dd></div>`).join(""); }
function renderKv(r) {
  $("cpfKv").innerHTML = kv([
    ["CPF refund (total)", money(r.cpf.refund)],
    ["…lump sum used at completion, with interest", money(r.cpf.lumpRefund)],
    ["…CPF-paid instalments, with interest", money(r.cpf.mortgageRefund)],
    ["CPF principal used", money(r.cpf.principal)],
    ["Accrued interest (OA-equivalent)", money(r.cpf.interest)],
  ]);
  $("wealthKv").innerHTML = kv([
    ["Ending wealth (cash in hand + CPF refund)", money(r.endingWealth)],
    ["Total capital deployed (cash + CPF principal)", money(r.capitalDeployed)],
    ["Net wealth change", money(r.netWealthChange), signCls(r.netWealthChange)],
    ["Equity CAGR (incl. CPF)", pct(r.equityCagr)],
    ["Simple average annual cash return (old sheet's method, not annualised)", pct(r.simpleAvg)],
    ["Break-even sale price", (() => { const be = (sensitivity(r.inputs).find((x) => x.breakEven) || {}).price; return isFinite(be) ? `${money(be)} (${money(be / r.inputs.area)} psf)` : "—"; })()],
  ]);
}
function renderHow(r) {
  const I = r.inputs;
  $("howBody").innerHTML = `
  <h3>Profit</h3>
  <pre>Agent         = sale × agent% × (1 + GST)
Gross proceeds = sale − agent − legal/other − SSD − loan at sale
Cash in hand  = gross proceeds − CPF refund
Cash invested = cash price + cash BSD/ABSD + legal + reno + other
              + cash mortgage + MCST + property tax + other − net rent
Net cash profit = cash in hand − cash invested</pre>
  <h3>Annualised return</h3>
  <pre>XIRR: Σ CFₖ / (1+r)^((dₖ − d₀)/365) = 0   (Excel XIRR convention)
  d₀ = purchase completion: −cash at purchase
  monthly, same day each month: −(cash mortgage + MCST + tax + other) + net rent
  sale completion: + cash in hand
Cash CAGR  = (cash in hand / cash invested)^(1/n) − 1
Price CAGR = (sale / purchase)^(1/n) − 1,   n = days held / 365.25</pre>
  <h3>Loan (monthly rest)</h3>
  <pre>Instalment = PMT(r/12, months left, balance), rounded to cents
Interest   = opening balance × r / 12;  principal = instalment − interest
Repriced instalment (or back-solved rate) applies after month ${I.repriceMonth}
Loan at sale comes from this schedule, never loan − Σ instalments.</pre>
  <h3>CPF refund</h3>
  <pre>Lump sum (price + BSD/ABSD + other CPF) × (1 + ${I.cpfRate}%)^n
+ Σ CPF part of each instalment × (1 + ${I.cpfRate}%)^((N − m)/12)</pre>
  <h3>Seller's stamp duty (purchases on/after 4 Jul 2025)</h3>
  <pre>Years from purchase OTP/S&amp;P to sale OTP/S&amp;P:
 &lt;1: 16%  &lt;2: 12%  &lt;3: 8%  &lt;4: 4%  on/after 4th anniversary: 0%
SSD = INT(rate × max(sale price, market value)), min S$1 if due.
Blank OTP dates: completion dates are used as a proxy and the chip says “unknown”.</pre>
  <h3>Property tax and BSD</h3>
  <p>IRAS progressive tables: owner-occupier (from 1 Jan 2025), non-owner-occupier (from 1 Jan 2024), residential BSD (from 15 Feb 2023), rounded down to the dollar. Tables live in <code>rates.js</code>.</p>
  <h3>Assumptions you can change</h3>
  <ul>
    <li>Property tax is paid ${I.ptTiming === "jan" ? "in January each year (one full year's tax for each January in the hold)" : "on each anniversary of completion"}.</li>
    <li>MCST is billed ${I.mcstFreq === "quarterly" ? "quarterly, 3 months in advance, on months 1, 4, 7 …" : "monthly"}.</li>
    <li>If the sale is not on the same day of the month as the purchase, the part month is pro-rated and interest accrues on the loan for those days.</li>
    <li>The CPF interest is planning-grade, not the CPF Board's exact day count.</li>
    <li>No imputed rent for living in the home, no early-repayment penalty unless you enter it.</li>
  </ul>
  <p class="notadvice">Planning model, not tax or legal advice.</p>`;
}

/* ---------- actions ---------- */
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
function setInputs(inputs, source) {
  state = { inputs: normalise(inputs), source };
  save(); buildForm(); render();
}

function init() {
  buildForm();
  const form = $("form");
  form.addEventListener("input", onInput);
  form.addEventListener("change", onInput);
  form.addEventListener("submit", (e) => e.preventDefault());
  $("btnExport").addEventListener("click", () => download(`property-scenario-${stamp()}.json`, JSON.stringify(toScenario(state.inputs, VERSION), null, 2) + "\n", "application/json"));
  $("btnCsv").addEventListener("click", () => { if (last && last.ok) download(`property-cashflows-${stamp()}.csv`, toCSV(last), "text/csv"); });
  $("btnImport").addEventListener("click", () => $("fileImport").click());
  $("fileImport").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try { setInputs(fromScenario(JSON.parse(await file.text())), "imported"); }
    catch (err) { alert("Could not import: " + err.message); }
    e.target.value = "";
  });
  $("btnReset").addEventListener("click", () => {
    if (confirm("Replace all inputs with the example values? Export first if you want to keep your current scenario.")) setInputs(EXAMPLE, "example");
  });
  $("btnMonthly").addEventListener("click", (e) => {
    const wrap = $("monthlyWrap"), open = wrap.hidden;
    wrap.hidden = !open;
    e.currentTarget.setAttribute("aria-expanded", String(open));
    e.currentTarget.textContent = open ? "Hide monthly table" : "Show monthly table";
    if (open && last && last.ok) renderMonthly(last);
  });
  $("yearTable").addEventListener("click", (e) => {
    const b = e.target.closest(".rowbtn"); if (!b) return;
    const row = $(b.getAttribute("aria-controls")), open = row.hidden;
    row.hidden = !open; b.setAttribute("aria-expanded", String(open));
  });
  let rt = 0;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => last && last.ok && renderCharts(last), 120); });
  render();
}
init();

/* test hook for automated checks */
window.__propcalc = { importScenario: (obj) => setInputs(fromScenario(obj), "imported"), get result() { return last; } };
