/* =============================================================================
   rates.js — IRAS tables in ONE place. A budget change should be a one-line edit.
   Source: spec.md §1.1, §1.4, §2.1 (verified by PropertyGuru, 28 Nov 2026).
   Planning model only — not tax or legal advice.
   ============================================================================= */

/* Buyer's Stamp Duty, residential — effective on/after 15 Feb 2023.
   Each tier: [band width in S$, rate]. Last band is open-ended. Result rounded DOWN to S$1, minimum S$1.
   Verified against IRAS on 28 Nov 2026 (rates "On or after 15 Feb 2023", residential column:
   first 180k 1%, next 180k 2%, next 640k 3%, next 500k 4%, next 1.5m 5%, remaining 6%):
   https://www.iras.gov.sg/taxes/stamp-duty/for-property/buying-or-acquiring-property/buyer's-stamp-duty-(bsd) */
export const BSD_RESIDENTIAL = {
  effective: "2023-02-15",
  tiers: [
    [180000, 0.01],
    [180000, 0.02],
    [640000, 0.03],
    [500000, 0.04],
    [1500000, 0.05],
    [Infinity, 0.06],
  ],
};

/* Seller's Stamp Duty, residential — purchases on/after 4 Jul 2025.
   Rate by completed years held, counted from OTP/S&P acquisition date to OTP/S&P sale date.
   A sale ON the 4th anniversary is exempt (IRAS Example 3). Rounded DOWN to S$1, min S$1 if > 0. */
export const SSD_RESIDENTIAL = {
  effective: "2025-07-04",
  ratesByYear: [0.16, 0.12, 0.08, 0.04], // sold within year 1, 2, 3, 4
  exemptAfterYears: 4,
};

/* Property tax, owner-occupier — rates effective 1 Jan 2025. [band width on AV, rate] */
export const PT_OWNER_OCCUPIER = {
  effective: "2025-01-01",
  tiers: [
    [12000, 0.0],
    [28000, 0.04],
    [10000, 0.06],
    [25000, 0.10],
    [10000, 0.14],
    [15000, 0.20],
    [40000, 0.26],
    [Infinity, 0.32],
  ],
};

/* Property tax, non-owner-occupier — rates effective 1 Jan 2024. */
export const PT_NON_OWNER_OCCUPIER = {
  effective: "2024-01-01",
  tiers: [
    [30000, 0.12],
    [15000, 0.20],
    [15000, 0.28],
    [Infinity, 0.36],
  ],
};

/* 2026-only rebate for owner-occupied residential property: 10%, capped at S$500. Optional toggle. */
export const PT_REBATE_2026 = { year: 2026, rate: 0.10, cap: 500 };

/* Progressive-tier helper (no rounding). */
export function tiered(amount, tiers) {
  let rest = Math.max(0, amount), total = 0;
  for (const [width, rate] of tiers) {
    const slice = Math.min(rest, width);
    total += slice * rate;
    rest -= slice;
    if (rest <= 0) break;
  }
  return total;
}

/* Small epsilon so 0.1+0.2-style float error never drops a whole dollar under INT(). */
const intDown = (x) => Math.floor(x + 1e-7);

export function bsd(price) {
  if (!(price > 0)) return 0;
  return Math.max(1, intDown(tiered(price, BSD_RESIDENTIAL.tiers)));
}

export function propertyTax(av, occupancy) {
  return tiered(av, occupancy === "noo" ? PT_NON_OWNER_OCCUPIER.tiers : PT_OWNER_OCCUPIER.tiers);
}

/* SSD rate given acquisition and sale dates (Date objects, UTC midnight). */
export function ssdRate(acq, sale, addYears) {
  const t = SSD_RESIDENTIAL;
  if (sale >= addYears(acq, t.exemptAfterYears)) return 0;
  for (let k = t.exemptAfterYears - 1; k >= 1; k--) {
    if (sale >= addYears(acq, k)) return t.ratesByYear[k];
  }
  return t.ratesByYear[0];
}

export function ssdAmount(rate, base) {
  if (rate <= 0) return 0;
  return Math.max(1, intDown(rate * base));
}
