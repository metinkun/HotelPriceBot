import React, { useEffect, useMemo, useRef, useState } from "react";
import { cx } from "./format.js";

// Bagimsiz SVG grafikler (kutuphane yok). Renkler: dogrulanmis 8'li kategorik palet (acik/koyu ayri adim).
// Siteye gore SABIT renk: ayni site her grafikte ayni renk. 9+ seri icin ayni renkler kesikli cizgiyle (ikincil kodlama).
const LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const PROVIDER_ORDER = ["etstur", "tatilsepeti", "jolly", "tatilbudur", "touristica", "setur", "gezinomi", "enuygun", "mngturizm", "tatilsitesi", "prontotour", "tatilcikus", "tatildukkani", "coraltatil"];

export function isDark() { return typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark"; }
export function useIsDark() {
  const [d, setD] = useState(isDark);
  useEffect(() => {
    const mo = new MutationObserver(() => setD(isDark()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => mo.disconnect();
  }, []);
  return d;
}
// key: seri anahtari (site adi, otel id, oda adi...), i: gorunum sirasi. Siteler sabit slot alir.
export function chartColor(key, i = 0, dark = isDark()) {
  let idx = PROVIDER_ORDER.indexOf(key);
  if (key === "min") return { color: dark ? "#E2E8F0" : "#0B1026", dash: "" }; // "sitelerin en ucuzu": metin rengi, kalin
  if (idx < 0) idx = i;
  const pal = dark ? DARK : LIGHT;
  return { color: pal[idx % pal.length], dash: idx >= pal.length ? "6 4" : "" };
}

export const fmtCompact = (v) => (v == null ? "—" : Math.abs(v) >= 10000 ? new Intl.NumberFormat("tr-TR", { maximumFractionDigits: Math.abs(v) >= 100000 ? 0 : 1 }).format(v / 1000) + "K" : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(v));
const fmtFull = (v) => (v == null ? "—" : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(v));
const parseT = (t) => (t && t.length === 10 ? new Date(t + "T00:00:00") : new Date(t));
const fmtTick = (d, span) => (span > 200 * 86400e3 ? d.toLocaleDateString("tr-TR", { month: "short", year: "2-digit" }) : d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }));
const fmtX = (t) => (t && t.length === 10 ? parseT(t).toLocaleDateString("tr-TR", { dateStyle: "medium" }) : parseT(t).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }));

function niceTicks(min, max, n = 5) {
  if (!(max > min)) { const v = min || 0; return { ticks: [v], lo: v - 1, hi: v + 1 }; }
  const raw = (max - min) / n; const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(6));
  return { ticks, lo, hi };
}
function useSize(ref, fallback = 600) {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((es) => { const cw = es[0].contentRect.width; if (cw > 0) setW(cw); });
    ro.observe(ref.current); return () => ro.disconnect();
  }, []);
  return w;
}

// Legend: seri anahtari (cizgi) + etiket; tiklaninca gizle/goster
export function Legend({ series, hidden, onToggle, colorOf }) {
  return (
    <div className="sr-legend">
      {series.map((s, i) => { const c = colorOf(s, i); const off = hidden.has(s.key); return (
        <span role="button" tabIndex={0} key={s.key} className={cx("sr-legend-item", off && "off")} onClick={() => onToggle(s.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(s.key); } }} title={off ? "Göster" : "Gizle"}>
          <svg width="18" height="8"><line x1="0" y1="4" x2="18" y2="4" stroke={c.color} strokeWidth="2.5" strokeDasharray={c.dash} strokeLinecap="round" /></svg>
          <em>{s.label || s.key}</em>
        </span>); })}
    </div>
  );
}

/** Cok serili zaman cizgisi. series: [{key,label,points:[{t,v,available,...}]}]
 *  yFormat: eksen/ipucu bicimi; onPointClick(point, series); emphasizeKey: kalin cizilecek seri ("min");
 *  markSearchId: bu aramaya ait nokta(lar) dikey cizgi + etiketle isaretlenir (listede secili satir <-> grafik baglantisi) */
export function LineChart({ series = [], height = 280, yFormat = fmtCompact, tipFormat = fmtFull, unit = "", onPointClick, emptyText = "Bu filtrede veri yok", legend = true, emphasizeKey, colorOf, className, markSearchId, markLabel = "seçili arama" }) {
  const dark = useIsDark();
  const ref = useRef(null); const width = useSize(ref);
  const [hidden, setHidden] = useState(new Set());
  const [hover, setHover] = useState(null); // {x, t}
  const col = colorOf || ((s, i) => chartColor(s.key, i, dark));
  const toggle = (k) => setHidden((h) => { const n = new Set(h); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const visible = series.filter((s) => !hidden.has(s.key));
  const pad = { l: 56, r: 16, t: 14, b: 30 };
  const W = Math.max(280, width), H = height, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;

  const model = useMemo(() => {
    const times = new Set(); const vals = [];
    visible.forEach((s) => s.points.forEach((p) => { times.add(p.t); if (p.v != null) vals.push(p.v); }));
    const ts = [...times].map((t) => ({ t, ms: parseT(t).getTime() })).sort((a, b) => a.ms - b.ms);
    if (!ts.length) return null;
    let x0 = ts[0].ms, x1 = ts[ts.length - 1].ms; if (x1 === x0) { x0 -= 86400e3; x1 += 86400e3; }
    const vmin = vals.length ? Math.min(...vals) : 0, vmax = vals.length ? Math.max(...vals) : 1;
    const padV = (vmax - vmin) * 0.12 || Math.abs(vmax) * 0.05 || 1;
    const { ticks, lo, hi } = niceTicks(vmin - padV, vmax + padV, 5);
    const x = (ms) => pad.l + ((ms - x0) / (x1 - x0)) * iw;
    const y = (v) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * ih;
    // x etiketleri: en fazla ~7
    const span = x1 - x0; const nx = Math.max(2, Math.min(7, Math.floor(iw / 90)));
    const xt = []; for (let i = 0; i <= nx; i++) { const ms = x0 + (span * i) / nx; xt.push({ ms, label: fmtTick(new Date(ms), span) }); }
    return { ts, x, y, ticks, xt, x0, x1, lo, hi, span };
  }, [visible, width, height]);

  if (!model) return <div ref={ref} className={cx("sr-chart", className)} style={{ height }}><div className="sr-chart-empty">{emptyText}</div></div>;
  const { ts, x, y, ticks, xt } = model;
  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect(); const px = e.clientX - rect.left;
    let best = null; for (const t of ts) { const d = Math.abs(x(t.ms) - px); if (!best || d < best.d) best = { d, t }; }
    if (best) setHover({ t: best.t.t, px: x(best.t.ms) });
  };
  const hoverRows = hover ? visible.map((s, i) => ({ s, i, p: s.points.find((p) => p.t === hover.t) })).filter((r) => r.p) : [];
  // uc etiketleri (<=4 seri): cakisanlari atla
  const endLabels = []; if (visible.length <= 4) { const used = []; visible.forEach((s, i) => { const last = [...s.points].reverse().find((p) => p.v != null); if (!last) return; const yy = y(last.v); if (used.some((u) => Math.abs(u - yy) < 13)) return; used.push(yy); endLabels.push({ x: x(parseT(last.t).getTime()), y: yy, text: yFormat(last.v) + unit, i }); }); }
  // Ipucu: cizginin sagina acilir; sag yarida (nokta sag kenara yaklasinca) cizginin soluna gecer, boylece kesilmez ve noktayi ortmez
  const tipFlip = hover ? hover.px > W * 0.55 : false;
  const tipPos = hover ? (tipFlip ? { right: Math.max(0, W - hover.px + 12) } : { left: hover.px + 12 }) : {};
  // secili arama isaretcisi: gorunur serilerde searchId eslesen ilk nokta
  let mark = null;
  if (markSearchId != null) { for (const s of visible) { const p = s.points.find((q) => String(q.searchId) === String(markSearchId)); if (p) { mark = { px: x(parseT(p.t).getTime()), p }; break; } } }
  return (
    <div ref={ref} className={cx("sr-chart", className)}>
      <svg width={W} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Fiyat grafiği">
        {ticks.map((v) => <g key={v}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="sr-grid" /><text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="sr-axis">{yFormat(v)}{unit}</text></g>)}
        {xt.map((t, i) => <text key={i} x={x(t.ms)} y={H - 8} textAnchor={i === 0 ? "start" : i === xt.length - 1 ? "end" : "middle"} className="sr-axis">{t.label}</text>)}
        {visible.map((s, i) => {
          const c = col(s, i); const strong = s.key === emphasizeKey;
          const segs = []; let cur = [];
          s.points.forEach((p) => { if (p.v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(p); }); if (cur.length) segs.push(cur);
          return (
            <g key={s.key}>
              {segs.map((seg, j) => <polyline key={j} fill="none" stroke={c.color} strokeWidth={strong ? 3 : 2} strokeDasharray={c.dash} strokeLinejoin="round" strokeLinecap="round" points={seg.map((p) => `${x(parseT(p.t).getTime())},${y(p.v)}`).join(" ")} />)}
              {s.points.map((p, j) => {
                const px = x(parseT(p.t).getTime()); const hv = hover && hover.t === p.t;
                if (p.v == null) return <circle key={j} cx={px} cy={H - pad.b - 4} r={3.5} fill="var(--surface)" stroke={c.color} strokeWidth="1.5" className="sr-pt-hollow" />;
                const single = segs.some((sg) => sg.length === 1 && sg[0] === p);
                const mk = markSearchId != null && String(p.searchId) === String(markSearchId);
                return (hv || single || mk || s.points.length <= 24) ? <circle key={j} cx={px} cy={y(p.v)} r={hv || mk ? 5 : 3.5} fill={c.color} stroke={mk ? "var(--text)" : "var(--surface)"} strokeWidth="2" style={{ cursor: onPointClick ? "pointer" : "default" }} onClick={() => onPointClick && onPointClick(p, s)} /> : null;
              })}
            </g>);
        })}
        {endLabels.map((l, k) => <text key={k} x={Math.min(l.x + 6, W - 4)} y={l.y + 4} className="sr-axis strong" textAnchor={l.x + 60 > W ? "end" : "start"} dy={l.x + 60 > W ? -10 : 0}>{l.text}</text>)}
        {mark && <g className="sr-mark" pointerEvents="none">
          <line x1={mark.px} x2={mark.px} y1={pad.t} y2={H - pad.b} />
          <text x={mark.px + (mark.px + 90 > W ? -6 : 6)} y={pad.t + 10} textAnchor={mark.px + 90 > W ? "end" : "start"}>{markLabel}</text>
        </g>}
        {hover && <line x1={hover.px} x2={hover.px} y1={pad.t} y2={H - pad.b} className="sr-crosshair" />}
      </svg>
      {hover && hoverRows.length > 0 && (
        <div className="sr-tip" style={{ ...tipPos, top: 6 }}>
          <div className="sr-tip-h">{fmtX(hover.t)}</div>
          {hoverRows.sort((a, b) => (a.p.v ?? Infinity) - (b.p.v ?? Infinity)).map(({ s, i, p }) => { const c = col(s, i); return (
            <div key={s.key} className="sr-tip-row" onClick={() => onPointClick && onPointClick(p, s)} style={{ cursor: onPointClick ? "pointer" : "default" }}>
              <svg width="14" height="6"><line x1="0" y1="3" x2="14" y2="3" stroke={c.color} strokeWidth="2.5" strokeDasharray={c.dash} /></svg>
              <b>{p.v == null ? (p.error ? "hata" : "müsait değil") : tipFormat(p.v) + unit}</b><span>{s.label || s.key}{p.roomName ? ` · ${p.roomName}` : ""}</span>
            </div>); })}
          {hoverRows[0]?.p?.checkIn && <div className="sr-tip-f">Konaklama {hoverRows[0].p.checkIn} → {hoverRows[0].p.checkOut}{hoverRows[0].p.nights ? ` · ${hoverRows[0].p.nights} gece` : ""}{onPointClick ? " · tıkla: aramayı aç" : ""}</div>}
        </div>
      )}
      {legend && series.length > 1 && <Legend series={series} hidden={hidden} onToggle={toggle} colorOf={col} />}
    </div>
  );
}

/** Yatay cubuk: items [{key,label,value,sub,color}] — deger ucta, <=24px kalinlik, 4px yuvarlak uc. */
export function HBar({ items = [], format = fmtFull, unit = "", max, emptyText = "Veri yok", onClick, colorOf, className }) {
  const dark = useIsDark();
  if (!items.length) return <div className={cx("sr-chart", className)}><div className="sr-chart-empty">{emptyText}</div></div>;
  const mx = max ?? Math.max(...items.map((i) => i.value || 0), 1);
  return (
    <div className={cx("sr-hbar", className)}>
      {items.map((it, i) => { const c = it.color || (colorOf ? colorOf(it, i) : chartColor(it.key, i, dark)).color; const w = Math.max(0, Math.min(100, ((it.value || 0) / mx) * 100)); return (
        <div key={it.key} className={cx("sr-hbar-row", onClick && "click")} onClick={() => onClick && onClick(it)} title={it.title || ""}>
          <div className="sr-hbar-l"><span className="sr-swatch" style={{ background: c }} />{it.label}{it.sub && <small className="muted"> {it.sub}</small>}</div>
          <div className="sr-hbar-track"><div className="sr-hbar-fill" style={{ width: w + "%", background: c }} /></div>
          <div className="sr-hbar-v">{it.value == null ? "—" : format(it.value) + unit}</div>
        </div>); })}
    </div>
  );
}

/** Dikey sutunlar (gun bazli kullanim vb.): items [{t,label,value,sub}] */
export function Columns({ items = [], height = 180, format = fmtFull, color, emptyText = "Veri yok", className }) {
  const dark = useIsDark();
  const ref = useRef(null); const width = useSize(ref);
  const [hov, setHov] = useState(null);
  if (!items.length) return <div ref={ref} className={cx("sr-chart", className)} style={{ height }}><div className="sr-chart-empty">{emptyText}</div></div>;
  const c = color || chartColor("etstur", 0, dark).color;
  const pad = { l: 40, r: 8, t: 10, b: 24 }; const W = Math.max(240, width), H = height, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const { ticks, hi } = niceTicks(0, Math.max(...items.map((i) => i.value || 0), 1), 4);
  const slot = iw / items.length; const bw = Math.min(24, Math.max(2, slot - 2));
  const y = (v) => pad.t + (1 - v / (hi || 1)) * ih;
  const every = Math.ceil(items.length / Math.max(2, Math.floor(iw / 70)));
  return (
    <div ref={ref} className={cx("sr-chart", className)}>
      <svg width={W} height={H}>
        {ticks.map((v) => <g key={v}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="sr-grid" /><text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="sr-axis">{fmtCompact(v)}</text></g>)}
        {items.map((it, i) => { const x = pad.l + slot * i + (slot - bw) / 2; const h = Math.max(0, y(0) - y(it.value || 0)); return (
          <g key={i} onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)}>
            <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} fill="transparent" />
            {h > 0 && <path d={`M${x},${y(0)} v${-(h - Math.min(4, h))} q0,-${Math.min(4, h)} ${Math.min(4, bw / 2)},-${Math.min(4, h)} h${bw - 2 * Math.min(4, bw / 2)} q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, h)} v${h - Math.min(4, h)} z`} fill={c} opacity={hov === null || hov === i ? 1 : 0.55} />}
            {i % every === 0 && <text x={pad.l + slot * i + slot / 2} y={H - 6} textAnchor="middle" className="sr-axis">{it.label}</text>}
          </g>); })}
      </svg>
      {hov !== null && <div className="sr-tip" style={{ left: Math.min(pad.l + slot * hov + slot, W - 200), top: 4 }}><div className="sr-tip-h">{items[hov].title || items[hov].label}</div><div className="sr-tip-row"><b>{format(items[hov].value)}</b><span>{items[hov].sub || ""}</span></div></div>}
    </div>
  );
}

/** Fiyat degisimi yuzdesi rozeti: yon + isaret, renk tek basina anlam tasimaz. */
export function Delta({ pct, invert = false, suffix = "" }) {
  if (pct == null || Number.isNaN(pct)) return <span className="muted">—</span>;
  const up = pct > 0.05, down = pct < -0.05; const good = invert ? up : down;
  return <span className={cx("sr-delta", up || down ? (good ? "good" : "bad") : "flat")}>{up ? "▲" : down ? "▼" : "•"} {Math.abs(pct).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}%{suffix}</span>;
}
