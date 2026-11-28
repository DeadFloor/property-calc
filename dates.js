/* dates.js — UTC date helpers (no time zones, no DST). ISO "YYYY-MM-DD" in, Date out. */
export function parseISO(s) {
  if (!s || typeof s !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isNaN(d) ? null : d;
}
export function toISO(d) {
  return d.toISOString().slice(0, 10);
}
const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/* EDATE: same day-of-month k months later, clamped to month end (like Excel). */
export function addMonths(d, k) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + k, day = d.getUTCDate();
  const ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
  return new Date(Date.UTC(ty, tm, Math.min(day, dim(ty, tm))));
}
export function addYears(d, k) {
  return addMonths(d, 12 * k);
}
export function daysBetween(a, b) {
  return Math.round((b - a) / 86400000);
}
/* Whole months from a to b (Excel DATEDIF "M"). */
export function monthsBetween(a, b) {
  let n = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate() && addMonths(a, n) > b) n--;
  while (n > 0 && addMonths(a, n) > b) n--;
  return Math.max(0, n);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtDate(d) {
  return d ? `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}` : "—";
}
