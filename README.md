# Property sale calculator

A phone-first, offline planning calculator for selling a Singapore private property:
**net cash profit**, **cash in hand at sale**, **XIRR** on dated monthly cash flows, cash and price CAGR,
Seller's Stamp Duty status, CPF refund with accrued interest, a waterfall, value/loan/equity chart,
year-by-year and monthly tables, and a sale-price sensitivity table with the break-even price.

Live: https://deadfloor.github.io/property-calc/

> **Example values — import your scenario.** The app ships with made-up example numbers.
> Your own figures stay in your browser (localStorage) and in scenario files you export. Nothing is sent anywhere.

Planning model, not tax or legal advice.

## Use

- Edit inputs; results update live and autosave in this browser.
- **Export JSON** saves a scenario file; **Import** loads one; **Reset to example values** clears back to the example.
- **CSV cash flows** downloads the monthly schedule and the XIRR cash-flow column.
- Installable as a PWA; works offline after the first visit.

## What's new in 1.1.0

- Plain-language labels everywhere, each with an ⓘ button that opens a one-line explanation.
- Returns: headline "Yearly return on your cash (compounded)", beside the timing-adjusted return and the simple average from the old spreadsheet, with a "How this is calculated" box listing every cost counted as cash invested.
- New "Budget for your next home" section: Buyer's Stamp Duty on IRAS tiers, downpayment split, left over or shortfall, and the highest price you could afford.

## Model notes

- IRAS tables (BSD, SSD, property tax) live in `rates.js` with their effective dates.
- Loan balance comes from the monthly-rest amortisation schedule (instalments rounded to cents), never `loan − Σ instalments`.
- XIRR uses Excel's actual/365 convention on dated flows: purchase completion, then the same day of each month, then sale completion.
- Assumptions you can switch: property tax paid each January (or each anniversary), MCST billed quarterly in advance (or monthly).
- SSD counts from OTP/S&P dates. If those are blank the chip says "unknown", completion dates are used as a proxy, and the 4% year-4 amount is shown as a risk.

## Develop

No build step and no dependencies.

```sh
python3 -m http.server 8000   # then open http://localhost:8000/
node test.js                  # unit + example-value regression tests
```

Optional private regression: `SCENARIO=/path/to/your-scenario.json node test.js` (expects a matching
`your-scenario.expected.json`). These files are git-ignored; keep real figures out of this public repo.
`privacy-check.sh` scans the repo against a private pattern list before every push.

Bump `version.js` on every release: the service-worker cache name derives from it, and new versions activate immediately.

## Credits

IBM Plex Sans and IBM Plex Mono © IBM Corp., used under the SIL Open Font License 1.1.
