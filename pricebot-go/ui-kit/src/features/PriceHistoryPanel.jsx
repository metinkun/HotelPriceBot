import React, { useEffect, useMemo, useState } from "react";
import { Field, Select, Segmented, ChipSelect, Input } from "../Form.jsx";
import { Card, EmptyState, Skeleton, Alert } from "../Card.jsx";
import { Button } from "../Button.jsx";
import { DataTable } from "../Table.jsx";
import { LineChart, Delta, fmtCompact, chartColor, useIsDark } from "../Chart.jsx";
import { fmtTL, fmtDate, fmtDay } from "../format.js";

export const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}=${encodeURIComponent(Array.isArray(v) ? v.join(",") : v)}`).join("&");
const iso = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
export const RANGE_PRESETS = [{ value: "30", label: "30 gün" }, { value: "90", label: "90 gün" }, { value: "180", label: "180 gün" }, { value: "all", label: "Tümü" }, { value: "custom", label: "Özel" }];
export function rangeToDates(range, custom, dataFrom) {
  if (range === "custom") return { from: custom.from, to: custom.to };
  if (range === "all") return { from: dataFrom || daysAgo(365), to: iso(new Date()) };
  return { from: daysAgo(Number(range)), to: iso(new Date()) };
}
export const METRICS = [{ value: "total", label: "Toplam" }, { value: "nightly", label: "Gecelik" }, { value: "discount", label: "İndirim %" }];
export const SOURCES = [{ value: "all", label: "Tümü" }, { value: "scheduled", label: "Planlı" }, { value: "instant", label: "Anlık" }];
export const AXES = [{ value: "searched", label: "Arama tarihi" }, { value: "checkin", label: "Giriş tarihi" }];
export const metricFmt = (m) => (m === "discount" ? { y: (v) => Math.round(v), tip: (v) => Math.round(v), unit: "%" } : { y: fmtCompact, tip: (v) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(v), unit: " ₺" });

/** Kapsam filtreleri (tarih araligi + kaynak) — tek satir, grafiklerin ustunde. */
export function ScopeBar({ scope, onChange, dataFrom, children }) {
  return (
    <div className="sr-filters">
      <Field label="Dönem"><Segmented value={scope.range} onChange={(range) => onChange({ ...scope, range })} options={RANGE_PRESETS} /></Field>
      {scope.range === "custom" && <>
        <Field label="Başlangıç"><Input type="date" value={scope.custom.from} onChange={(e) => onChange({ ...scope, custom: { ...scope.custom, from: e.target.value } })} /></Field>
        <Field label="Bitiş"><Input type="date" value={scope.custom.to} onChange={(e) => onChange({ ...scope, custom: { ...scope.custom, to: e.target.value } })} /></Field>
      </>}
      <Field label="Kaynak"><Segmented value={scope.source} onChange={(source) => onChange({ ...scope, source })} options={SOURCES} /></Field>
      {children}
      {dataFrom && <div className="muted small" style={{ alignSelf: "flex-end", paddingBottom: 8 }}>Veri {fmtDay(dataFrom)} tarihinden itibaren</div>}
    </div>
  );
}
export const defaultScope = () => ({ range: "90", source: "all", custom: { from: daysAgo(90), to: iso(new Date()) } });
export const scopeQuery = (scope, dataFrom) => ({ ...rangeToDates(scope.range, scope.custom, dataFrom), source: scope.source === "all" ? "" : scope.source });

/** KPI kutulari */
export function Kpis({ items }) {
  return <div className="sr-kpis">{items.map((k, i) => <div className="sr-kpi" key={i}><div className="k">{k.label}</div><div className="v" title={typeof k.value === "string" ? k.value : undefined}>{k.value}</div>{k.sub && <div className="sub">{k.sub}</div>}</div>)}</div>;
}

/**
 * Fiyat gecmisi paneli: otel + site(ler) + donem secimi, KPI'lar ve cok serili cizgi grafigi.
 * props: api(path), base ("/api/portal/reports" | "/api/admin/reports"), extra ({clientId}) , compact (gecmis ekrani),
 *        onOpenSearch(searchId), hotelId/onHotelChange (kontrollu secim, opsiyonel), scope/onScope (disaridan kapsam), filters (onceden yuklenmis)
 */
export function PriceHistoryPanel({ api, base, extra = {}, compact = false, onOpenSearch, hotelId: hotelProp, onHotelChange, scope: scopeProp, onScope, filters: filtersProp, title = "Fiyat değişimi", emptyAction }) {
  const dark = useIsDark();
  const [filters, setFilters] = useState(filtersProp || null);
  const [hotelState, setHotelState] = useState("");
  const hotelId = hotelProp ?? hotelState; const setHotel = onHotelChange || setHotelState;
  const [providers, setProviders] = useState([]); // bos = tum siteler
  const [scopeState, setScopeState] = useState(defaultScope);
  const scope = scopeProp || scopeState; const setScope = onScope || setScopeState;
  const [metric, setMetric] = useState("total");
  const [axis, setAxis] = useState("searched");
  const [showMin, setShowMin] = useState(true);
  const [table, setTable] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => { if (filtersProp) { setFilters(filtersProp); return; } api(`${base}/filters?${qs(extra)}`).then(setFilters).catch((e) => setErr(e.message)); }, [extra.clientId]);
  useEffect(() => { if (filters && !hotelId && filters.defaultHotelId) setHotel(filters.defaultHotelId); }, [filters]);
  useEffect(() => {
    if (!filters || !hotelId) { if (filters && !filters.hotels?.length) setLoading(false); return; }
    setLoading(true); setErr("");
    api(`${base}/price-history?${qs({ ...extra, hotelId, providers, metric, axis, ...scopeQuery(scope, filters.dataFrom) })}`).then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, [filters, hotelId, providers.join(","), metric, axis, scope.range, scope.source, scope.custom.from, scope.custom.to]);

  const f = metricFmt(metric);
  const series = useMemo(() => {
    if (!data) return [];
    const s = [...(data.series || [])];
    if (showMin && data.cheapest && s.length > 1 && metric !== "discount") s.push(data.cheapest);
    return s;
  }, [data, showMin, metric]);
  const providerOpts = (filters?.providers || []).map((p) => ({ value: p.name, label: p.label, disabled: !p.enabled, title: p.enabled ? "" : "Site kapalı" }));
  const stats = data?.providerStats || [];
  const cheapestSite = stats.filter((s) => s.cheapestCount > 0).sort((a, b) => b.cheapestCount - a.cheapestCount)[0];
  const minSer = data?.cheapest; const priced = minSer?.points?.filter((p) => p.v != null) || [];
  const first = priced[0]?.v, last = priced[priced.length - 1]?.v;
  const change = first && last ? ((last - first) / first) * 100 : null;
  const lastPt = priced[priced.length - 1];
  const kpis = data && minSer && metric !== "discount" ? [
    { label: axis === "checkin" ? "En son giriş tarihi, en ucuz" : "Son arama, en ucuz site", value: fmtTL(minSer.last), sub: lastPt ? `${fmtDate(lastPt.t)}${lastPt.roomName ? " · " + lastPt.roomName : ""}` : "" },
    { label: "Dönem en düşük", value: fmtTL(minSer.min), sub: `${priced.length} fiyatlı arama` },
    { label: "Dönem en yüksek", value: fmtTL(minSer.max), sub: `Ortalama ${fmtTL(minSer.avg)}` },
    { label: "Dönem değişimi", value: <Delta pct={change} />, sub: first != null ? `${fmtTL(first)} → ${fmtTL(last)}` : "" },
    { label: "En sık en ucuz site", value: cheapestSite ? cheapestSite.label : "—", sub: cheapestSite ? `${cheapestSite.cheapestCount} aramada (%${Math.round(cheapestSite.cheapestRate)})` : "" },
  ] : null;

  const noHotels = filters && !filters.hotels?.length;
  const body = (
    <>
      <div className="sr-filters">
        <Field label="Otel" style={{ minWidth: 220, flex: compact ? "1 1 220px" : "0 1 320px" }}>
          <Select value={hotelId} onChange={(e) => setHotel(e.target.value)}>{(filters?.hotels || []).map((h) => <option key={h.hotelId} value={h.hotelId}>{h.name}</option>)}</Select>
        </Field>
        <Field label="Ölçü"><Segmented value={metric} onChange={setMetric} options={METRICS} /></Field>
        <Field label="Yatay eksen"><Segmented value={axis} onChange={setAxis} options={AXES} /></Field>
        {!scopeProp && <Field label="Dönem"><Segmented value={scope.range} onChange={(range) => setScope({ ...scope, range })} options={RANGE_PRESETS} /></Field>}
        {!scopeProp && scope.range === "custom" && <><Field label="Başlangıç"><Input type="date" value={scope.custom.from} onChange={(e) => setScope({ ...scope, custom: { ...scope.custom, from: e.target.value } })} /></Field><Field label="Bitiş"><Input type="date" value={scope.custom.to} onChange={(e) => setScope({ ...scope, custom: { ...scope.custom, to: e.target.value } })} /></Field></>}
        {!scopeProp && <Field label="Kaynak"><Segmented value={scope.source} onChange={(source) => setScope({ ...scope, source })} options={SOURCES} /></Field>}
      </div>
      <Field label={providers.length ? `Siteler (${providers.length} seçili)` : "Siteler (tümü)"} hint={compact ? null : "Seçim yoksa tüm siteler çizilir. Grafik altındaki açıklamadan tek tek gizleyebilirsiniz."}>
        <div className="sr-row center" style={{ gap: 8 }}>
          <ChipSelect value={providers} onChange={setProviders} options={providerOpts} />
          {providers.length > 0 && <Button size="sm" variant="ghost" icon="x" onClick={() => setProviders([])}>Temizle</Button>}
        </div>
      </Field>
      {err && <Alert tone="bad">{err}</Alert>}
      {kpis && <Kpis items={kpis} />}
      <div style={{ opacity: loading ? 0.5 : 1, transition: "opacity .2s", marginTop: kpis ? 0 : 12 }}>
        {loading && !data ? <Skeleton h={compact ? 220 : 300} /> : (
          <LineChart series={series} height={compact ? 240 : 320} yFormat={f.y} tipFormat={f.tip} unit={f.unit} emphasizeKey="min" onPointClick={onOpenSearch ? (p) => onOpenSearch(p.searchId, p) : undefined}
            emptyText={data && data.observations === 0 ? "Bu otel ve dönem için fiyat kaydı yok. Planlı arama tanımlayın; her çalışma bu grafiğe bir nokta ekler." : "Bu filtrede veri yok"} />
        )}
      </div>
      <div className="sr-row between center" style={{ marginTop: 8 }}>
        <div className="muted small">{data ? `${data.observations} gözlem · ${series.length} seri · içi boş nokta = müsait değil` : ""}{data?.series?.length > 1 && metric !== "discount" ? <> · <label style={{ cursor: "pointer" }}><input type="checkbox" checked={showMin} onChange={(e) => setShowMin(e.target.checked)} /> "Sitelerin en ucuzu" çizgisi</label></> : null}</div>
        <Button size="sm" variant="ghost" icon="list" onClick={() => setTable(!table)}>{table ? "Tabloyu gizle" : "Tablo görünümü"}</Button>
      </div>
      {table && data && (
        <DataTable dense pageSize={20} rows={series.flatMap((s, i) => s.points.map((p, j) => ({ id: `${s.key}-${j}`, site: s.label || s.key, key: s.key, i, ...p })))} onRowClick={onOpenSearch ? (r) => onOpenSearch(r.searchId, r) : undefined}
          columns={[
            { key: "t", title: axis === "checkin" ? "Giriş" : "Arama", primary: true, render: (r) => (axis === "checkin" ? r.t : fmtDate(r.t)) },
            { key: "site", title: "Site", render: (r) => <span className="sr-row center" style={{ gap: 6 }}><span className="sr-swatch" style={{ background: chartColor(r.key, r.i, dark).color }} />{r.site}</span> },
            { key: "v", title: METRICS.find((m) => m.value === metric)?.label || "Değer", render: (r) => (r.v == null ? <span className="muted">{r.error ? "hata" : "müsait değil"}</span> : f.tip(r.v) + f.unit) },
            { key: "room", title: "Oda", render: (r) => [r.roomName, r.boardType].filter(Boolean).join(" · ") || "—", hideOnMobile: true },
            { key: "stay", title: "Konaklama", render: (r) => `${r.checkIn} → ${r.checkOut}`, hideOnMobile: true },
          ]} />
      )}
    </>
  );
  if (noHotels) return <Card title={title}><EmptyState icon="chart" title="Tanımlı otel yok" text="Grafik için önce otel ekleyin." action={emptyAction} /></Card>;
  return compact ? <Card title={title} subtitle={data?.hotelName ? `${data.hotelName} · noktaya tıklayınca o arama açılır` : "Planlı ve anlık aramalardan derlenen fiyat seyri"}>{body}</Card> : body;
}
