/* charts.js — inline SVG, drawn at the container's pixel width (no scrolling, no libraries). */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function short(x) {
  const a = Math.abs(x), s = x < 0 ? "−" : "";
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
  if (a >= 1e3) return `${s}${Math.round(a / 1e3)}k`;
  return `${s}${Math.round(a)}`;
}
function niceStep(range, ticks) {
  const raw = range / ticks, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/* Horizontal waterfall. steps: [{label, value, kind: start|cost|loan|cpf|total}] */
export function waterfall(steps, width, money) {
  const rowH = 44, labelH = 16, padL = 8, padR = 8, top = 4;
  const h = top + steps.length * rowH + 22;
  let run = 0;
  const bars = steps.map((s) => {
    let a, b;
    if (s.kind === "start" || s.kind === "total") { a = 0; b = s.value; run = s.value; }
    else { a = run; b = run + s.value; run = b; }
    return { ...s, a, b };
  });
  const lo = Math.min(0, ...bars.map((x) => Math.min(x.a, x.b)));
  const hi = Math.max(0, ...bars.map((x) => Math.max(x.a, x.b)));
  const W = width - padL - padR;
  const X = (v) => padL + ((v - lo) / (hi - lo || 1)) * W;
  let svg = `<svg class="wf" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}" role="img" aria-label="Waterfall from sale price to net cash profit">`;
  bars.forEach((s, i) => {
    const y = top + i * rowH, x1 = X(Math.min(s.a, s.b)), x2 = X(Math.max(s.a, s.b));
    const cls = s.kind === "total" ? (s.value < 0 ? "b-total-neg" : "b-total") : s.kind === "start" ? "b-start" : s.kind === "loan" ? "b-loan" : s.kind === "cpf" ? "b-cpf" : "b-cost";
    svg += `<text x="${padL}" y="${y + 12}" class="wf-l">${esc(s.label)}</text>`;
    svg += `<text x="${width - padR}" y="${y + 12}" class="wf-v${s.value < 0 && s.kind === "total" ? " neg" : ""}" text-anchor="end">${esc(money(s.value))}</text>`;
    svg += `<line x1="${X(0)}" x2="${X(0)}" y1="${y + labelH}" y2="${y + rowH - 6}" class="axis0"/>`;
    svg += `<rect x="${x1}" y="${y + labelH + 2}" width="${Math.max(1.5, x2 - x1)}" height="${rowH - labelH - 10}" rx="3" class="${cls}"/>`;
    if (i < bars.length - 1) {
      const nx = X(s.b);
      svg += `<line x1="${nx}" x2="${nx}" y1="${y + rowH - 8}" y2="${y + rowH + labelH + 2}" class="wf-conn"/>`;
    }
  });
  // scale
  const step = niceStep(hi - lo, Math.max(2, Math.floor(W / 90)));
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-6; v += step) {
    svg += `<text x="${X(v)}" y="${h - 4}" class="tick" text-anchor="middle">${short(v)}</text>`;
  }
  return svg + "</svg>";
}

/* Line chart: pts [{m, value, loan}] → value, loan, equity lines. */
export function lineChart(pts, width) {
  const h = 240, padL = 48, padR = 10, padT = 10, padB = 28;
  const W = width - padL - padR, H = h - padT - padB;
  const maxM = pts[pts.length - 1].m || 1;
  const eq = pts.map((p) => p.value - p.loan);
  const hi = Math.max(...pts.map((p) => p.value), ...pts.map((p) => p.loan));
  const lo = Math.min(0, ...eq);
  const step = niceStep(hi - lo, 4);
  const yMax = Math.ceil(hi / step) * step, yMin = Math.floor(lo / step) * step;
  const X = (m) => padL + (m / maxM) * W, Y = (v) => padT + (1 - (v - yMin) / (yMax - yMin || 1)) * H;
  const path = (f) => pts.map((p, i) => `${i ? "L" : "M"}${X(p.m).toFixed(1)},${Y(f(p, i)).toFixed(1)}`).join("");
  let svg = `<svg class="lc" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}" role="img" aria-label="Estimated value, outstanding loan and equity by month">`;
  for (let v = yMin; v <= yMax + 1e-6; v += step) {
    svg += `<line x1="${padL}" x2="${width - padR}" y1="${Y(v)}" y2="${Y(v)}" class="grid${Math.abs(v) < 1e-6 ? " zero" : ""}"/><text x="${padL - 6}" y="${Y(v) + 4}" class="tick" text-anchor="end">${short(v)}</text>`;
  }
  const mStep = maxM <= 24 ? 6 : maxM <= 60 ? 12 : 24;
  for (let m = 0; m <= maxM + 1e-6; m += mStep) svg += `<text x="${X(m)}" y="${h - 8}" class="tick" text-anchor="middle">${m}</text>`;
  svg += `<path d="${path((p) => p.value)}" class="ln ln-value"/>`;
  svg += `<path d="${path((p) => p.loan)}" class="ln ln-loan"/>`;
  svg += `<path d="${path((p, i) => eq[i])}" class="ln ln-equity"/>`;
  svg += `<text x="4" y="${h - 8}" class="tick" text-anchor="start">Month</text>`;
  return svg + "</svg>";
}
