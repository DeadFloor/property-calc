/* ui.js — DOM wiring. All maths lives in model.js and friends. */
import { EXAMPLE, compute, normalise, sensitivity, yearly, toScenario, fromScenario, toCSV, num } from "./model.js";
import { fmtDate } from "./dates.js";
import { bsd } from "./rates.js";
import { lineChart, waterfall } from "./charts.js";
import { INFO } from "./text.js";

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
      F("exitMode", "How do you want to set the sale price?", { type: "seg", options: [["price", "Type a price"], ["psf", "Gain per sq ft"], ["cagr", "Yearly rise %"]] }),
      F("salePrice", "Sale price (S$)", { showIf: (i) => i.exitMode === "price", lever: true }),
      F("psfGain", "Price gain per sq ft, per year (S$)", { showIf: (i) => i.exitMode === "psf", lever: true }),
      F("priceCagr", "Assumed yearly rise in property price (%)", { showIf: (i) => i.exitMode === "cagr", lever: true }),
      F("compBuy", "Purchase completion date", { type: "date" }),
      F("compSell", "Sale completion date", { type: "date", lever: true }),
      F("otpBuy", "Option date / Sale & Purchase date — when you bought", { type: "date", optional: true }),
      F("otpSell", "Option date / Sale & Purchase date — when you sell", { type: "date", optional: true }),
      F("rate1", "Interest rate before it changes (% a year)", { showIf: (i) => i.mode1 === "rate" }),
      F("mode2", "After the rate changes, use", { type: "seg", options: [["rate", "A rate"], ["instalment", "A monthly instalment"]] }),
      F("rate2", "Interest rate after it changes (% a year)", { showIf: (i) => i.mode2 === "rate" }),
      F("inst2", "Monthly instalment after the rate changes (S$)", { showIf: (i) => i.mode2 === "instalment" }),
      F("agentPct", "Agent commission (% of sale price)"),
    ],
  },
  {
    id: "property", title: "Property & purchase", fields: [
      F("label", "Name of this scenario", { type: "text" }),
      F("area", "Floor area (sq ft)"),
      F("price", "Purchase price (S$)", { lever: true }),
      F("cashDP", "Cash towards the price (S$)"),
      F("cpfDP", "Central Provident Fund (CPF) towards the price (S$)"),
      F("bsdCash", "Buyer's Stamp Duty — paid in cash (S$)"),
      F("bsdCpf", "Buyer's Stamp Duty — paid from CPF (S$)"),
      F("absdCash", "Additional Buyer's Stamp Duty — cash (S$)"),
      F("absdCpf", "Additional Buyer's Stamp Duty — from CPF (S$)"),
      F("legalBuy", "Legal fees when buying (S$)"),
      F("reno", "Renovation and furniture (S$)"),
      F("otherBuy", "Other purchase costs (S$)"),
    ],
  },
  {
    id: "loan", title: "Financing", fields: [
      F("loan", "Loan amount (S$)"),
      F("tenureYears", "Loan length (years)"),
      F("repriceMonth", "Interest rate changes after month"),
      F("mode1", "Before the rate changes, use", { type: "seg", options: [["rate", "A rate"], ["instalment", "A monthly instalment"]] }),
      F("inst1", "Monthly instalment before the rate changes (S$)", { showIf: (i) => i.mode1 === "instalment" }),
      F("cashShare", "Cash you pay towards each instalment (S$ a month)"),
      F("cashShare2", "Cash towards each instalment after the rate changes (S$ a month)", { optional: true }),
    ],
  },
  {
    id: "cpf", title: "Central Provident Fund (CPF)", fields: [
      F("cpfRate", "CPF Ordinary Account interest rate (% a year)"),
      F("cpfOther", "Other CPF used at completion (S$)"),
    ],
  },
  {
    id: "hold", title: "Holding costs & rent", fields: [
      F("occupancy", "Do you live in the property?", { type: "seg", options: [["oo", "Yes, I live in it"], ["noo", "No (rented or empty)"]] }),
      F("av", "Annual Value (from your property tax bill) (S$ a year)"),
      F("ptOverride", "Property tax — type your own (S$ a year)", { optional: true }),
      F("rebate2026", "Apply the 2026 property tax rebate", { type: "check" }),
      F("ptTiming", "Property tax is paid", { type: "seg", options: [["jan", "Every January"], ["anniv", "On each purchase anniversary"]] }),
      F("mcst", "Maintenance fees (S$ a month)"),
      F("mcstFreq", "Maintenance fees are billed", { type: "seg", options: [["quarterly", "Quarterly"], ["monthly", "Monthly"]] }),
      F("otherHold", "Other holding costs (S$ a month)"),
      F("rent", "Rent received (S$ a month)"),
      F("vacancy", "Empty months per year"),
      F("rentTaxPct", "Income tax on rent (%)"),
    ],
  },
  {
    id: "sale", title: "Sale costs", fields: [
      F("gst", "GST (goods and services tax) on commission (%)"),
      F("legalSell", "Legal fees when selling (S$)"),
      F("otherSell", "Other sale costs (S$)"),
      F("mvSale", "Market value at sale, if higher than the price (S$)", { optional: true }),
    ],
  },
  {
    id: "budget", title: "Budget for your next home", fields: [
      F("budgetP1", "Target price 1 (S$)", { optional: true }),
      F("budgetP2", "Target price 2 (S$)", { optional: true }),
      F("budgetP3", "Target price 3 (S$)", { optional: true }),
      F("budgetLtv", "Most the bank will lend (% of the price)"),
      F("budgetLegal", "Legal fees for the next home (S$)"),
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
const infoBtn = (id, name) => `<button type="button" class="info" aria-expanded="false" aria-controls="${id}" aria-label="What does “${esc(name)}” mean?"><span aria-hidden="true">i</span></button>`;
const explainP = (id, text) => `<p class="explain" id="${id}" hidden>${esc(text)}</p>`;
function fieldHTML(f) {
  const id = "f_" + f.k, v = state.inputs[f.k], xid = "x_" + f.k, info = INFO[f.k] || "";
  const hint = explainP(xid, info), derived = `<p class="derived" id="d_${f.k}" aria-live="polite"></p>`;
  if (f.type === "seg") {
    return `<fieldset class="field seg" data-k="${f.k}"><legend>${esc(f.label)} ${infoBtn(xid, f.label)}</legend>${hint}<div class="segs">${f.options.map(([val, lab]) =>
      `<label class="segopt"><input type="radio" name="${id}" value="${val}" ${v === val ? "checked" : ""}><span>${esc(lab)}</span></label>`).join("")}</div>${derived}</fieldset>`;
  }
  if (f.type === "check") {
    return `<div class="field check" data-k="${f.k}"><div class="lblrow"><label class="checkrow"><input type="checkbox" id="${id}" ${v ? "checked" : ""}><span>${esc(f.label)}</span></label>${infoBtn(xid, f.label)}</div>${hint}${derived}</div>`;
  }
  const attrs = f.type === "date" ? `type="date"` : f.type === "text" ? `type="text"` : `type="text" inputmode="decimal" spellcheck="false"`;
  const val = v === "" || v == null || (typeof v === "number" && !isFinite(v)) ? "" : String(v);
  return `<div class="field${f.lever ? " lever" : ""}" data-k="${f.k}"><div class="lblrow"><label for="${id}">${esc(f.label)}</label>${infoBtn(xid, f.label)}</div>${hint}<input ${attrs} id="${id}" value="${esc(val)}" aria-describedby="d_${f.k}">${derived}</div>`;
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

/* ---------- ⓘ explainers ---------- */
function injectInfo() {
  document.querySelectorAll("[data-info]").forEach((el, i) => {
    if (el.dataset.ready) return;
    el.dataset.ready = "1";
    const key = el.dataset.info, id = "xs_" + key + "_" + i;
    const name = el.dataset.name || el.textContent.replace(/\s+/g, " ").trim();
    el.insertAdjacentHTML("beforeend", " " + infoBtn(id, name));
    const p = document.createElement("p");
    p.className = "explain"; p.id = id; p.hidden = true; p.textContent = INFO[key] || "";
    const host = el.closest("[data-host]") || el.closest("summary") || el.closest(".ssd");
    if (host) host.appendChild(p); else el.after(p);
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button.info");
  if (!b) return;
  e.preventDefault(); e.stopPropagation(); // also stops a <summary> from toggling
  const p = document.getElementById(b.getAttribute("aria-controls"));
  if (!p) return;
  const open = p.hidden;
  p.hidden = !open;
  b.setAttribute("aria-expanded", String(open));
});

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
  $("holdBadge").textContent = `Hold ${h.years.toFixed(2)} years`;

  setMoney("outProfit", res.netProfit);
  setMoney("outCash", res.cashInHand);
  $("outCashSub").textContent = `Total cash invested ${money(res.totalCash)}`;
  setPct("outCashCagr", res.cashCagr, res.cashInHand <= 0 ? "not defined: no cash back" : null);
  setPct("outXirr", res.xirr);
  setPct("outSimple", res.simpleAvg);
  setPct("outPriceCagr", res.priceCagr);
  $("cardProfit").classList.toggle("is-neg", res.netProfit < 0);

  // Seller's Stamp Duty chip
  const s = res.ssd, chip = $("ssdChip");
  chip.className = "ssd ssd-" + s.status;
  let txt;
  if (s.status === "red") txt = `Seller's Stamp Duty payable: ${money(s.amount)} (${(s.rate * 100).toFixed(0)}% — sale before the 4th anniversary${s.datesKnown ? "" : "; completion dates used because the option / Sale & Purchase dates are blank"})`;
  else if (!s.datesKnown) txt = `Seller's Stamp Duty unknown — enter the option date / Sale & Purchase date for buying and selling. If the sale fell just inside year 4 it would be 4% = ${money(s.riskAmount)} (a risk, not counted)`;
  else if (s.daysToAnn4 < 30) txt = `Seller's Stamp Duty: none due, but the sale is within 30 days of the 4th anniversary (${fmtDate(s.ann4)}). Risk: ${money(s.riskAmount)}`;
  else txt = `Seller's Stamp Duty: none due — the sale is on or after the 4th anniversary (${fmtDate(s.ann4)})`;
  $("ssdText").textContent = txt;

  const w = $("warnings");
  w.hidden = !res.warnings.length;
  w.innerHTML = res.warnings.map((x) => `<li>${esc(x)}</li>`).join("");

  renderDerived(res);
  renderCharts(res);
  renderTables(res);
  renderKv(res);
  renderReturnsHow(res);
  renderBudget(res);
  renderHow(res);
}
function setMoney(id, x) { const el = $(id); el.textContent = money(x); el.className = "big " + signCls(x); }
function setPct(id, x, alt) { const el = $(id); el.textContent = alt && !isFinite(x) ? alt : pct(x); el.className = signCls(x); }
function setDerived(k, text) { const el = $("d_" + k); if (el) el.textContent = text || ""; }

function renderDerived(r) {
  const I = r.inputs, L = r.loan;
  setDerived("salePrice", `${money(r.exitPsf)} per sq ft · average yearly price rise ${pct(r.priceCagr)}`);
  setDerived("psfGain", `Sale price ${money(r.P1)} (${money(r.exitPsf)} per sq ft; purchase ${money(r.entryPsf)} per sq ft)`);
  setDerived("priceCagr", `Sale price ${money(r.P1)} (${money(r.exitPsf)} per sq ft)`);
  setDerived("compSell", `Held ${r.hold.years.toFixed(2)} years · ${r.hold.months} months${r.hold.stubDays ? ` + ${r.hold.stubDays} days` : ""}`);
  setDerived("rate1", `Instalment ${money(L.pmt1, 2)} a month (${money(L.pmt1 * 12, 2)} a year)`);
  setDerived("inst1", `Works out to ${(L.r1 * 100).toFixed(4)}% a year`);
  setDerived("rate2", `Instalment ${money(L.pmt2, 2)} a month on ${money(L.balAtReprice)} left after month ${L.repriceMonth}`);
  setDerived("inst2", `Works out to ${(L.r2 * 100).toFixed(4)}% a year on ${money(L.balAtReprice)}`);
  setDerived("bsdCash", `IRAS tiers give ${money(bsd(I.price))} in total (cash + CPF)`);
  setDerived("av", `Property tax ${money(r.ptAnnual, 2)} a year`);
  setDerived("ptOverride", I.ptOverride === "" ? `Using the calculated ${money(r.ptAnnual, 2)}` : "");
  setDerived("agentPct", `Commission plus GST: ${money(r.agent, 2)}`);
  setDerived("otpBuy", r.ssd.datesKnown ? `4th anniversary: ${fmtDate(r.ssd.ann4)}` : "");
  setDerived("loan", I.price > 0 ? `Loan is ${(L.L0 / I.price * 100).toFixed(1)}% of the price · loan left at sale ${money(L.L1, 2)}` : "");
  setDerived("cashShare", `CPF pays ${money(Math.max(0, L.pmt1 - I.cashShare), 2)} a month before the rate changes`);
  setDerived("cpfRate", `CPF refund ${money(r.cpf.refund, 2)}`);
  setDerived("budgetLtv", `You would pay at least ${(100 - (isFinite(I.budgetLtv) ? I.budgetLtv : 0)).toFixed(0)}% of the price yourself`);
}

function renderCharts(r) {
  const wfEl = $("waterfall"), lcEl = $("lineChart");
  const wpx = Math.max(280, Math.floor(wfEl.clientWidth || 340));
  const steps = [
    { label: "Sale price", value: r.P1, kind: "start" },
    { label: "Agent commission + sales tax (GST)", value: -r.agent, kind: "cost" },
    { label: "Legal & other sale costs", value: -r.saleLegal, kind: "cost" },
    { label: "Seller's Stamp Duty", value: -r.ssd.amount, kind: "cost" },
    { label: "Loan repaid (not a cost)", value: -r.loan.L1, kind: "loan" },
    { label: "CPF refund to your Ordinary Account", value: -r.cpf.refund, kind: "cpf" },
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
  yt.innerHTML = `<thead><tr><th scope="col">Year</th><th scope="col">Value</th><th scope="col">Loan left</th><th scope="col">Equity</th>
    <th scope="col" class="wide">Cash you paid</th><th scope="col" class="wide">Paid from CPF</th><th scope="col" class="wide">Interest</th><th scope="col" class="wide">Property tax</th><th scope="col" class="wide">Maintenance + other</th><th scope="col" class="wide">Rent</th></tr></thead><tbody>` +
    ys.map((y) => `<tr><th scope="row"><button type="button" class="rowbtn" aria-expanded="false" aria-controls="yx${y.year}">${y.year}${y.months < 12 ? `<small> (${y.months} mo)</small>` : ""}</button><span class="yr">${y.year}${y.months < 12 ? `<small> (${y.months} months)</small>` : ""}</span></th>
      <td>${money(y.value)}</td><td>${money(y.loan)}</td><td>${money(y.equity)}</td>
      <td class="wide">${money(y.cashOut)}</td><td class="wide">${money(y.cpfMtg)}</td><td class="wide">${money(y.interest)}</td><td class="wide">${money(y.tax)}</td><td class="wide">${money(y.mcst)}</td><td class="wide">${money(y.rent)}</td></tr>
      <tr class="xrow" id="yx${y.year}" hidden><td colspan="4"><dl class="kv kv-tight">
        <div><dt>Cash you paid (mortgage, maintenance, tax, other − rent)</dt><dd>${money(y.cashOut)}</dd></div>
        <div><dt>Mortgage paid from CPF</dt><dd>${money(y.cpfMtg)}</dd></div>
        <div><dt>Interest / loan repaid</dt><dd>${money(y.interest)} / ${money(y.principal)}</dd></div>
        <div><dt>Property tax</dt><dd>${money(y.tax)}</dd></div>
        <div><dt>Maintenance fees + other</dt><dd>${money(y.mcst)}</dd></div>
        <div><dt>Rent received</dt><dd>${money(y.rent)}</dd></div></dl></td></tr>`).join("") + "</tbody>";

  if (!$("monthlyWrap").hidden) renderMonthly(r);

  const rows = sensitivity(r.inputs);
  $("sensTable").innerHTML = `<thead><tr><th scope="col">Sale price</th><th scope="col">Cash in hand</th><th scope="col">Net profit</th><th scope="col">Yearly return</th></tr></thead><tbody>` +
    rows.map((x) => `<tr class="${x.breakEven ? "be" : x.step === 0 ? "base" : ""}"><th scope="row"><small>${esc(x.label)}</small>${money(x.price)}</th><td>${money(x.cashInHand)}</td><td class="${signCls(Math.round(x.netProfit))}">${money(x.netProfit)}</td><td>${pct(x.xirr)}</td></tr>`).join("") + "</tbody>" +
    `<caption class="cap">Yearly return = timing-adjusted. “Break-even” is the sale price where net profit is zero.</caption>`;
}
function renderMonthly(r) {
  const head = ["Month", "Loan left", "Your cash flow", "Equity", "Instalment", "Interest", "Paid in cash", "Paid from CPF", "Maintenance fees", "Property tax", "Rent"];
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
    ["…money used at completion, with interest", money(r.cpf.lumpRefund)],
    ["…instalments paid from CPF, with interest", money(r.cpf.mortgageRefund)],
    ["CPF money used (before interest)", money(r.cpf.principal)],
    ["Interest added (what your account would have earned anyway)", money(r.cpf.interest)],
  ]);
  const be = (sensitivity(r.inputs).find((x) => x.breakEven) || {}).price;
  $("wealthKv").innerHTML = kv([
    ["Ending wealth (cash in hand + CPF refund)", money(r.endingWealth)],
    ["Total money put in (cash + CPF, before interest)", money(r.capitalDeployed)],
    ["Net wealth change", money(r.netWealthChange), signCls(r.netWealthChange)],
    ["Yearly return including CPF money (compounded)", pct(r.equityCagr)],
    ["Break-even sale price (profit = 0)", isFinite(be) ? `${money(be)} (${money(be / r.inputs.area)} per sq ft)` : "—"],
  ]);
}

function renderReturnsHow(r) {
  const n = r.hold.years, d = r.hold.days;
  const rows = r.components.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td class="${c.amount < 0 ? "neg" : ""}">${money(c.amount, 2)}</td></tr>`).join("");
  const cashFormula = isFinite(r.cashCagr)
    ? `(${money(r.cashInHand, 2)} ÷ ${money(r.totalCash, 2)}) ^ (1 ÷ ${n.toFixed(4)}) − 1 = ${pct(r.cashCagr, 4)}`
    : `not defined: cash in hand (${money(r.cashInHand, 2)}) is zero or negative, so there is nothing to compound`;
  $("returnsHowBody").innerHTML = `
  <h3>Cash invested: what is counted</h3>
  <table class="tbl tbl-kv"><tbody>${rows}
    <tr class="tot"><th scope="row">Total cash invested</th><td>${money(r.totalCash, 2)}</td></tr></tbody></table>
  <p class="small">Not counted: money paid from your CPF (${money(r.cpf.principal, 2)} before interest) and the bank's loan. Interest is already inside the mortgage instalments, so it is not added twice (interest paid over the hold: ${money(r.totals.interest, 2)} of ${money(r.totals.instalments, 2)} in instalments).</p>
  <h3>The three formulas in words</h3>
  <ol class="formulas">
    <li><strong>Yearly return on your cash (compounded)</strong> = (cash in hand ÷ total cash invested) raised to the power of 1 ÷ years held, minus 1.<br><code>${cashFormula}</code></li>
    <li><strong>Timing-adjusted</strong> = the single yearly rate at which all your dated payments (money out at purchase, then every month) and the cash in hand at sale add up to zero in today's money. Days between payments ÷ 365 are used, as in Excel's XIRR.<br><code>${pct(r.xirr, 4)}</code></li>
    <li><strong>Simple average per year (your original sheet's method)</strong> = net cash profit ÷ total cash invested ÷ years held. No compounding.<br><code>${money(r.netProfit, 2)} ÷ ${money(r.totalCash, 2)} ÷ ${n.toFixed(4)} = ${pct(r.simpleAvg, 4)}</code></li>
  </ol>
  <p class="small"><strong>Years held (n)</strong> = ${nf0.format(d)} days ÷ 365.25 = ${n.toFixed(4)} years (${r.hold.months} whole months${r.hold.stubDays ? ` + ${r.hold.stubDays} days` : ""}).</p>`;
}

function renderBudget(r) {
  const B = r.budget, I = r.inputs;
  $("budgetFunds").innerHTML = `<strong>Funds from this sale: ${money(B.funds)}</strong> = cash in hand ${money(r.cashInHand)} + CPF refund back to your CPF Ordinary Account ${money(r.cpf.refund)} ${infoBtn("xb_funds", "Funds from this sale")}<span class="explain" id="xb_funds" hidden>${esc(INFO.budgetFunds)}</span>`;
  const cards = B.rows.map((x) => {
    const short = x.leftover < 0;
    const dpPct = 100 - Math.min(99, Math.max(0, B.ltv));
    return `<section class="bcard"><h3>Target price ${money(x.price)}</h3><dl class="kv">` + kv([
      ["Buyer's Stamp Duty (IRAS tiers)", money(x.bsd)],
      ["Legal fees", money(x.legal)],
      ["Stamp duty + legal fees", money(x.bsd + x.legal)],
      ["Old sheet's flat 4% shortcut + legal fees", money(x.oldFlatTotal)],
      [`Bank loan (${B.ltv}% of price)`, money(x.loan)],
      [`Downpayment needed (${dpPct.toFixed(0)}%)`, money(x.downpayment)],
      ["…at least 5% of the price in cash", money(x.minCash)],
      ["…the rest, in cash or CPF", money(x.restCashOrCpf)],
    ]) + `</dl><p class="left ${short ? "short" : "ok"}"><span>${short ? "Shortfall" : "Left over"} after downpayment, stamp duty and legal fees</span><strong>${money(Math.abs(x.leftover))}</strong></p></section>`;
  }).join("");
  $("budgetCards").innerHTML = cards || '<p class="small">Enter at least one target price in the “Budget for your next home” inputs.</p>';
  const m = B.max;
  $("budgetMax").innerHTML = `<h3>Most you could afford ${infoBtn("xb_max", "Most you could afford")}</h3><span class="explain" id="xb_max" hidden>${esc(INFO.budgetMax)}</span>
    <p class="big">${money(m.price)}</p>
    <p class="small">Downpayment ${money(m.price * (1 - Math.min(0.99, B.ltv / 100)))} + Buyer's Stamp Duty ${money(bsd(m.price))} + legal fees ${money(B.legal)} uses up ${money(B.funds - m.leftover)} of your ${money(B.funds)} (found in ${m.iterations} halving steps).</p>
    ${isFinite(B.sheetMax) ? `<p class="small">For comparison, your old sheet's rough method (flat 4% duty on the highest target price) gives ${money(B.sheetMax)}.</p>` : ""}`;
}

function renderHow(r) {
  const I = r.inputs;
  $("howBody").innerHTML = `
  <h3>Profit</h3>
  <pre>Agent fee       = sale price × commission % × (1 + GST)
Gross proceeds  = sale price − agent fee − legal/other − Seller's Stamp Duty − loan left
Cash in hand    = gross proceeds − CPF refund
Cash invested   = cash towards price + cash stamp duties + legal + renovation + other
                + mortgage paid in cash + maintenance fees + property tax + other − rent
Net cash profit = cash in hand − cash invested</pre>
  <p class="small">GST = goods and services tax. IRAS = the Inland Revenue Authority of Singapore.</p>
  <h3>Yearly returns</h3>
  <pre>Compounded   = (cash in hand ÷ cash invested)^(1 ÷ n) − 1
Timing-adjusted = the yearly rate that makes all dated payments add up to zero
                  (Excel's XIRR; days ÷ 365 between payments)
  purchase completion: − cash at purchase
  same day each month: − (mortgage in cash + maintenance + tax + other) + net rent
  sale completion:     + cash in hand
Simple average = net cash profit ÷ cash invested ÷ n
Price rise     = (sale price ÷ purchase price)^(1 ÷ n) − 1
n = days held ÷ 365.25</pre>
  <h3>Loan (interest charged monthly on the balance)</h3>
  <pre>Instalment = standard loan formula for the months left, rounded to cents
Interest   = balance × yearly rate ÷ 12;  loan repaid = instalment − interest
After month ${I.repriceMonth} the new rate (or the rate worked out from your instalment) applies.
Loan left at sale comes from this month-by-month schedule, never from loan − total instalments.</pre>
  <h3>Central Provident Fund (CPF) refund</h3>
  <pre>Money used at completion × (1 + ${I.cpfRate}%)^n
+ each instalment's CPF part × (1 + ${I.cpfRate}%)^(years from that month to the sale)</pre>
  <h3>Seller's Stamp Duty (homes bought on or after 4 Jul 2025)</h3>
  <pre>Years between the purchase and sale option / Sale &amp; Purchase dates:
 under 1: 16%   under 2: 12%   under 3: 8%   under 4: 4%   4th anniversary or later: 0%
Duty = rate × higher of (sale price, market value), rounded down to the dollar.
If those dates are blank, completion dates stand in and the chip says “unknown”.</pre>
  <h3>Property tax and Buyer's Stamp Duty</h3>
  <p>IRAS tiers, rounded down to the dollar: owner-occupier property tax (from 1 Jan 2025), non-owner-occupier (from 1 Jan 2024) and residential Buyer's Stamp Duty (from 15 Feb 2023). They live in <code>rates.js</code>.</p>
  <h3>Assumptions you can change</h3>
  <ul>
    <li>Property tax is paid ${I.ptTiming === "jan" ? "every January (one full year's tax for each January in the hold)" : "on each anniversary of completion"}.</li>
    <li>Maintenance fees are billed ${I.mcstFreq === "quarterly" ? "quarterly, three months in advance, in months 1, 4, 7 and so on" : "monthly"}.</li>
    <li>If the sale is not on the same day of the month as the purchase, the part month is pro-rated and the loan accrues interest for those days.</li>
    <li>CPF interest is a planning estimate, not the CPF Board's exact day count.</li>
    <li>No value is put on living in the home, and there is no early-repayment penalty unless you enter one.</li>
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
  injectInfo();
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
