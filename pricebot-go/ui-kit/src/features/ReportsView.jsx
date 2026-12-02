import React, { useEffect, useMemo, useState } from "react";
import { Field, Select, Segmented, ChipSelect } from "../Form.jsx";
import { Card, EmptyState, Skeleton, Alert, Tabs, Badge } from "../Card.jsx";
import { Button } from "../Button.jsx";
import { DataTable } from "../Table.jsx";
import { LineChart, HBar, Columns, Delta, chartColor, useIsDark } from "../Chart.jsx";
import { PriceHistoryPanel, ScopeBar, Kpis, qs, defaultScope, scopeQuery, METRICS, AXES, metricFmt } from "./PriceHistoryPanel.jsx";
import { fmtTL, fmtDate, fmtDay, fmtNum } from "../format.js";

const TABS = [
  { value: "history", label: "Fiyat geçmişi", icon: "activity" },
  { value: "compare", label: "Site karşılaştırma", icon: "layers" },
  { value: "hotels", label: "Otel karşılaştırma", icon: "building" },
  { value: "rooms", label: "Oda fiyatları", icon: "bed" },
  { value: "sites", label: "Site performansı", icon: "globe" },
  { value: "summary", label: "Özet", icon: "chart" },
];
const useFetch = (api, url, deps) => {
  const [st, set] = useState({ data: null, loading: true, err: "" });
  useEffect(() => { if (!url) return; set((s) => ({ ...s, loading: true, err: "" })); api(url).then((data) => set({ data, loading: false, err: "" })).catch((e) => set({ data: null, loading: false, err: e.message })); }, deps);
  return st;
};
const Fade = ({ loading, children }) => <div style={{ opacity: loading ? 0.5 : 1, transition: "opacity .2s" }}>{children}</div>;
const pct = (v) => (v == null ? "—" : Math.round(v) + "%");
const secs = (ms) => (ms ? (ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " sn" : "—");

/** Raporlar: musteri kapsaminda tum sekmeler. props: api, base, extra({clientId}), onOpenSearch, tab/onTab (hash ile), initialHotelId */
export function ReportsView({ api, base, extra = {}, onOpenSearch, tab: tabProp, onTab, initialHotelId, emptyAction }) {
  const [tabState, setTabState] = useState("history"); const tab = tabProp || tabState; const setTab = onTab || setTabState;
  const [scope, setScope] = useState(defaultScope);
  const [hotelId, setHotelId] = useState(initialHotelId || "");
  const flt = useFetch(api, `${base}/filters?${qs(extra)}`, [extra.clientId]);
  const filters = flt.data;
  useEffect(() => { if (filters && !hotelId && filters.defaultHotelId) setHotelId(filters.defaultHotelId); }, [filters]);
  if (flt.err) return <Alert tone="bad">{flt.err}</Alert>;
  if (!filters) return <Skeleton h={320} />;
  if (!filters.hotels?.length) return <Card><EmptyState icon="chart" title="Raporlanacak otel yok" text="Önce otel ekleyin, sonra planlı arama tanımlayın. Her çalışma raporlara veri ekler." action={emptyAction} /></Card>;
  const sq = scopeQuery(scope, filters.dataFrom);
  const common = { api, base, extra, filters, scope, hotelId, setHotelId, sq, onOpenSearch };
  return (
    <div>
      <Tabs className="sr-report-tabs" value={tab} onChange={setTab} items={TABS} />
      <Card>
        <ScopeBar scope={scope} onChange={setScope} dataFrom={filters.dataFrom} />
        {tab === "history" && <PriceHistoryPanel api={api} base={base} extra={extra} filters={filters} scope={scope} hotelId={hotelId} onHotelChange={setHotelId} onOpenSearch={onOpenSearch} />}
        {tab === "compare" && <CompareTab {...common} />}
        {tab === "hotels" && <HotelsTab {...common} />}
        {tab === "rooms" && <RoomsTab {...common} />}
        {tab === "sites" && <SitesTab {...common} />}
        {tab === "summary" && <SummaryTab {...common} />}
      </Card>
    </div>
  );
}

function HotelSelect({ filters, hotelId, setHotelId, style }) {
  return <Field label="Otel" style={{ minWidth: 220, flex: "0 1 320px", ...style }}><Select value={hotelId} onChange={(e) => setHotelId(e.target.value)}>{filters.hotels.map((h) => <option key={h.hotelId} value={h.hotelId}>{h.name}</option>)}</Select></Field>;
}

/** Site karsilastirma: son gozlemde site fiyatlari (yatay cubuk) + donem istatistik tablosu */
function CompareTab({ api, base, extra, filters, hotelId, setHotelId, sq, onOpenSearch }) {
  const dark = useIsDark();
  const [mode, setMode] = useState("latest"); // latest | avg | min
  const { data, loading, err } = useFetch(api, hotelId ? `${base}/compare?${qs({ ...extra, hotelId, ...sq })}` : null, [hotelId, JSON.stringify(sq), extra.clientId]);
  const latest = data?.latest || []; const stats = data?.providerStats || [];
  const items = useMemo(() => {
    if (mode === "latest") return latest.filter((r) => r.price != null).map((r) => ({ key: r.provider, label: r.label, value: r.price, sub: r.roomName ? `${r.roomName}${r.boardType ? " · " + r.boardType : ""}` : "", title: `Arama ${fmtDate(r.at)} · ${r.checkIn} → ${r.checkOut}`, searchId: r.searchId }));
    return stats.filter((s) => (mode === "avg" ? s.avgPrice : s.minPrice) != null).map((s) => ({ key: s.provider, label: s.label, value: mode === "avg" ? s.avgPrice : s.minPrice, sub: `${s.priced} fiyat` })).sort((a, b) => a.value - b.value);
  }, [data, mode]);
  const unavailable = latest.filter((r) => r.price == null);
  const cheapest = items[0]; const dearest = items[items.length - 1];
  return (
    <>
      <div className="sr-filters">
        <HotelSelect filters={filters} hotelId={hotelId} setHotelId={setHotelId} />
        <Field label="Gösterim"><Segmented value={mode} onChange={setMode} options={[{ value: "latest", label: "Son fiyat" }, { value: "avg", label: "Dönem ortalaması" }, { value: "min", label: "Dönem en düşük" }]} /></Field>
      </div>
      {err && <Alert tone="bad">{err}</Alert>}
      {cheapest && dearest && <Kpis items={[
        { label: "En ucuz site", value: cheapest.label, sub: fmtTL(cheapest.value) },
        { label: "En pahalı site", value: dearest.label, sub: fmtTL(dearest.value) },
        { label: "Fark", value: fmtTL(dearest.value - cheapest.value), sub: <Delta pct={((dearest.value - cheapest.value) / cheapest.value) * 100} invert /> },
        { label: "Fiyat veren site", value: `${items.length}`, sub: unavailable.length && mode === "latest" ? `${unavailable.length} site müsait değil / hata` : `${filters.providers.length} siteden` },
      ]} />}
      <Fade loading={loading}>
        {loading && !data ? <Skeleton h={260} /> : <HBar items={items} unit=" ₺" emptyText="Bu dönemde bu otel için fiyat yok" onClick={mode === "latest" && onOpenSearch ? (it) => onOpenSearch(it.searchId) : undefined} />}
      </Fade>
      {mode === "latest" && unavailable.length > 0 && <div className="muted small" style={{ marginTop: 10 }}>Son aramada fiyat vermeyen: {unavailable.map((r) => r.label).join(", ")}</div>}
      <div style={{ marginTop: 18 }}>
        <h4 style={{ marginBottom: 8 }}>Dönem istatistikleri</h4>
        <DataTable dense rows={stats} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "label", title: "Site", primary: true, render: (s) => <span className="sr-row center" style={{ gap: 6 }}><span className="sr-swatch" style={{ background: chartColor(s.provider, 0, dark).color }} />{s.label}</span> },
          { key: "lastPrice", title: "Son", render: (s) => fmtTL(s.lastPrice), sortValue: (s) => s.lastPrice ?? Infinity },
          { key: "minPrice", title: "En düşük", render: (s) => fmtTL(s.minPrice), sortValue: (s) => s.minPrice ?? Infinity },
          { key: "avgPrice", title: "Ortalama", render: (s) => fmtTL(s.avgPrice), sortValue: (s) => s.avgPrice ?? Infinity },
          { key: "maxPrice", title: "En yüksek", render: (s) => fmtTL(s.maxPrice), hideOnMobile: true, sortValue: (s) => s.maxPrice ?? Infinity },
          { key: "cheapestRate", title: "En ucuz olma", render: (s) => `${s.cheapestCount} (${pct(s.cheapestRate)})`, sortValue: (s) => s.cheapestRate },
          { key: "availableRate", title: "Müsaitlik", render: (s) => pct(s.availableRate), hideOnMobile: true, sortValue: (s) => s.availableRate },
          { key: "avgDiscount", title: "Ort. indirim", render: (s) => (s.avgDiscount ? `%${Math.round(s.avgDiscount)}` : "—"), hideOnMobile: true, sortValue: (s) => s.avgDiscount },
        ]} empty={{ icon: "chart", title: "Veri yok" }} />
      </div>
    </>
  );
}

/** Otel karsilastirma: birden fazla otel, tek site veya sitelerin en ucuzu */
function HotelsTab({ api, base, extra, filters, sq, onOpenSearch }) {
  const [ids, setIds] = useState(() => filters.hotels.slice(0, 3).map((h) => h.hotelId));
  const [provider, setProvider] = useState("min");
  const [metric, setMetric] = useState("total");
  const [axis, setAxis] = useState("searched");
  const { data, loading, err } = useFetch(api, ids.length ? `${base}/hotels?${qs({ ...extra, hotelIds: ids, provider: provider === "min" ? "" : provider, metric, axis, ...sq })}` : null, [ids.join(","), provider, metric, axis, JSON.stringify(sq), extra.clientId]);
  const f = metricFmt(metric);
  const series = data?.series || [];
  const rows = series.map((s) => { const pts = s.points.filter((p) => p.v != null); const a = pts[0]?.v, b = pts[pts.length - 1]?.v; return { ...s, change: a && b ? ((b - a) / a) * 100 : null }; });
  return (
    <>
      <div className="sr-filters">
        <Field label="Site"><Select value={provider} onChange={(e) => setProvider(e.target.value)} style={{ minWidth: 200 }}><option value="min">Sitelerin en ucuzu</option>{filters.providers.map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}</Select></Field>
        <Field label="Ölçü"><Segmented value={metric} onChange={setMetric} options={METRICS} /></Field>
        <Field label="Yatay eksen"><Segmented value={axis} onChange={setAxis} options={AXES} /></Field>
      </div>
      <Field label={`Oteller (${ids.length} seçili)`} hint="En fazla 8 otel önerilir; daha fazlası renkleri tekrar eder (kesikli çizgi).">
        <div className="sr-row center" style={{ gap: 8 }}>
          <ChipSelect value={ids} onChange={setIds} options={filters.hotels.map((h) => ({ value: h.hotelId, label: h.name }))} />
          <Button size="sm" variant="ghost" onClick={() => setIds(ids.length === filters.hotels.length ? [] : filters.hotels.map((h) => h.hotelId))}>{ids.length === filters.hotels.length ? "Hiçbiri" : "Hepsi"}</Button>
        </div>
      </Field>
      {err && <Alert tone="bad">{err}</Alert>}
      <Fade loading={loading}>{loading && !data ? <Skeleton h={320} /> : <LineChart series={series} height={320} yFormat={f.y} tipFormat={f.tip} unit={f.unit} onPointClick={onOpenSearch ? (p) => onOpenSearch(p.searchId, p) : undefined} emptyText={ids.length ? "Seçili oteller için bu dönemde veri yok" : "Otel seçin"} />}</Fade>
      {rows.length > 0 && <div style={{ marginTop: 16 }}>
        <DataTable dense rows={rows} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "label", title: "Otel", primary: true, render: (s) => <span className="sr-row center" style={{ gap: 6 }}><span className="sr-swatch" style={{ background: chartColor(s.key, rows.indexOf(s)).color }} />{s.label}</span> },
          { key: "last", title: "Son", render: (s) => (s.last == null ? "—" : f.tip(s.last) + f.unit) },
          { key: "min", title: "En düşük", render: (s) => (s.min == null ? "—" : f.tip(s.min) + f.unit) },
          { key: "avg", title: "Ortalama", render: (s) => (s.avg == null ? "—" : f.tip(s.avg) + f.unit), hideOnMobile: true },
          { key: "max", title: "En yüksek", render: (s) => (s.max == null ? "—" : f.tip(s.max) + f.unit), hideOnMobile: true },
          { key: "change", title: "Dönem değişimi", render: (s) => <Delta pct={s.change} /> },
          { key: "count", title: "Gözlem", render: (s) => s.count, hideOnMobile: true },
        ]} />
      </div>}
    </>
  );
}

/** Oda fiyatlari: otel + site; oda/pansiyon bazinda seriler + son oda listesi */
function RoomsTab({ api, base, extra, filters, hotelId, setHotelId, sq, onOpenSearch }) {
  const [provider, setProvider] = useState(filters.providers.find((p) => p.enabled)?.name || "");
  const [axis, setAxis] = useState("searched");
  const { data, loading, err } = useFetch(api, hotelId && provider ? `${base}/rooms?${qs({ ...extra, hotelId, provider, axis, ...sq })}` : null, [hotelId, provider, axis, JSON.stringify(sq), extra.clientId]);
  const series = [...(data?.series || [])].sort((a, b) => b.count - a.count).slice(0, 8);
  const latest = data?.latest;
  const status = (s) => (s === "sold_out" ? <Badge tone="bad" dot={false}>dolu</Badge> : s === "on_request" ? <Badge tone="warn" dot={false}>sorunuz</Badge> : <Badge tone="ok" dot={false}>müsait</Badge>);
  return (
    <>
      <div className="sr-filters">
        <HotelSelect filters={filters} hotelId={hotelId} setHotelId={setHotelId} />
        <Field label="Site"><Select value={provider} onChange={(e) => setProvider(e.target.value)} style={{ minWidth: 180 }}>{filters.providers.map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}</Select></Field>
        <Field label="Yatay eksen"><Segmented value={axis} onChange={setAxis} options={AXES} /></Field>
      </div>
      {err && <Alert tone="bad">{err}</Alert>}
      <Fade loading={loading}>{loading && !data ? <Skeleton h={300} /> : <LineChart series={series} height={300} unit=" ₺" onPointClick={onOpenSearch ? (p) => onOpenSearch(p.searchId, p) : undefined} emptyText="Bu site için oda bazlı kayıt yok (oda listesi yalnızca son aramalarda saklanır)" />}</Fade>
      {(data?.series?.length || 0) > 8 && <div className="muted small" style={{ marginTop: 6 }}>{data.series.length - 8} oda tipi daha var; en sık görülen 8 tanesi çizildi. Tam liste aşağıdaki tabloda.</div>}
      {latest && <div style={{ marginTop: 18 }}>
        <div className="sr-row between center" style={{ marginBottom: 8 }}><h4>Son aramadaki oda listesi</h4><div className="muted small">{fmtDate(latest.at)} · {latest.checkIn} → {latest.checkOut}{onOpenSearch && <> · <a href="#" onClick={(e) => { e.preventDefault(); onOpenSearch(latest.searchId); }}>aramayı aç</a></>}</div></div>
        <DataTable dense rows={latest.rooms.map((r, i) => ({ id: i, ...r }))} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "roomName", title: "Oda", primary: true, render: (r) => r.roomName || "—", sub: (r) => r.boardType || "" },
          { key: "price", title: "Fiyat", render: (r) => fmtTL(r.price), sortValue: (r) => r.price ?? Infinity },
          { key: "listPrice", title: "Liste", render: (r) => fmtTL(r.listPrice), hideOnMobile: true },
          { key: "discountRate", title: "İndirim", render: (r) => (r.discountRate ? `%${Math.round(r.discountRate)}` : "—"), hideOnMobile: true },
          { key: "status", title: "Durum", render: (r) => status(r.status) },
        ]} />
      </div>}
    </>
  );
}

/** Site performansi: musaitlik, en ucuz olma, hata, sure */
function SitesTab({ api, base, extra, filters, hotelId, setHotelId, sq }) {
  const dark = useIsDark();
  const [allHotels, setAll] = useState(true);
  const [measure, setMeasure] = useState("cheapestRate");
  const { data, loading, err } = useFetch(api, `${base}/sites?${qs({ ...extra, hotelId: allHotels ? "" : hotelId, ...sq })}`, [allHotels, hotelId, JSON.stringify(sq), extra.clientId]);
  const stats = (data?.providerStats || []).filter((s) => s.observations > 0);
  const M = { cheapestRate: { label: "En ucuz olma oranı", fmt: pct, max: 100 }, availableRate: { label: "Müsaitlik oranı", fmt: pct, max: 100 }, errorRate: { label: "Hata oranı", fmt: pct, max: 100 }, avgDurationMs: { label: "Ortalama yanıt süresi", fmt: secs } }[measure];
  const items = stats.map((s) => ({ key: s.provider, label: s.label, value: measure === "errorRate" ? (s.observations ? (s.errors / s.observations) * 100 : 0) : s[measure], sub: `${s.observations} gözlem` })).sort((a, b) => (measure === "avgDurationMs" || measure === "errorRate" ? a.value - b.value : b.value - a.value));
  return (
    <>
      <div className="sr-filters">
        <Field label="Kapsam"><Segmented value={allHotels ? "all" : "one"} onChange={(v) => setAll(v === "all")} options={[{ value: "all", label: "Tüm oteller" }, { value: "one", label: "Tek otel" }]} /></Field>
        {!allHotels && <HotelSelect filters={filters} hotelId={hotelId} setHotelId={setHotelId} />}
        <Field label="Ölçü"><Segmented value={measure} onChange={setMeasure} options={Object.entries({ cheapestRate: "En ucuz", availableRate: "Müsaitlik", errorRate: "Hata", avgDurationMs: "Süre" }).map(([value, label]) => ({ value, label }))} /></Field>
      </div>
      {err && <Alert tone="bad">{err}</Alert>}
      <h4 style={{ margin: "4px 0 10px" }}>{M.label}</h4>
      <Fade loading={loading}>{loading && !data ? <Skeleton h={260} /> : <HBar items={items} format={(v) => M.fmt(v)} max={M.max} emptyText="Bu dönemde gözlem yok" />}</Fade>
      <div style={{ marginTop: 18 }}>
        <DataTable dense rows={stats} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "label", title: "Site", primary: true, render: (s) => <span className="sr-row center" style={{ gap: 6 }}><span className="sr-swatch" style={{ background: chartColor(s.provider, 0, dark).color }} />{s.label}</span> },
          { key: "observations", title: "Gözlem", render: (s) => s.observations },
          { key: "priced", title: "Fiyatlı", render: (s) => `${s.priced} (${pct(s.observations ? (s.priced / s.observations) * 100 : 0)})` },
          { key: "availableRate", title: "Müsait", render: (s) => pct(s.availableRate), hideOnMobile: true },
          { key: "errors", title: "Hata", render: (s) => s.errors, sortValue: (s) => s.errors },
          { key: "cheapestRate", title: "En ucuz", render: (s) => `${s.cheapestCount} (${pct(s.cheapestRate)})`, sortValue: (s) => s.cheapestRate },
          { key: "avgDiscount", title: "Ort. indirim", render: (s) => (s.avgDiscount ? `%${Math.round(s.avgDiscount)}` : "—"), hideOnMobile: true },
          { key: "avgDurationMs", title: "Yanıt", render: (s) => secs(s.avgDurationMs), hideOnMobile: true, sortValue: (s) => s.avgDurationMs },
          { key: "lastAt", title: "Son gözlem", render: (s) => fmtDate(s.lastAt), hideOnMobile: true },
        ]} />
      </div>
    </>
  );
}

/** Ozet: donem KPI'lari, gunluk kullanim, en cok degisen oteller */
function SummaryTab({ api, base, extra, sq }) {
  const sum = useFetch(api, `${base}/summary?${qs({ ...extra, ...sq })}`, [JSON.stringify(sq), extra.clientId]);
  const use = useFetch(api, `${base}/usage?${qs({ ...extra, from: sq.from, to: sq.to })}`, [sq.from, sq.to, extra.clientId]);
  const S = sum.data?.summary;
  const days = useMemo(() => {
    const m = new Map(); (use.data?.days || []).forEach((d) => { const k = String(d.day).slice(0, 10); const o = m.get(k) || { searches: 0, scheduledRuns: 0, apiJobs: 0, siteCalls: 0 }; o.searches += d.searches; o.scheduledRuns += d.scheduledRuns; o.apiJobs += d.apiJobs; o.siteCalls += d.siteCalls; m.set(k, o); });
    return [...m.entries()].sort().map(([k, v]) => ({ t: k, label: fmtDay(k).replace(/\s\d{4}$/, ""), title: fmtDay(k), value: v.searches + v.scheduledRuns + v.apiJobs, sub: `${v.searches} anlık · ${v.scheduledRuns} planlı · ${v.apiJobs} API · ${v.siteCalls} site çağrısı` }));
  }, [use.data]);
  const movers = S?.topMovers || [];
  return (
    <>
      {sum.err && <Alert tone="bad">{sum.err}</Alert>}
      {S && <Kpis items={[
        { label: "Arama", value: fmtNum(S.searches), sub: `${S.scheduledSearches} planlı · ${S.instantSearches} anlık` },
        { label: "Fiyat gözlemi", value: fmtNum(S.observations), sub: `${S.hotels} otel · ${S.providers} site` },
        { label: "En ucuz çıkan site", value: S.cheapestLabel || "—", sub: S.cheapestRate ? `aramaların %${Math.round(S.cheapestRate)}'inde` : "" },
        { label: "Fiyat eğilimi", value: <Delta pct={S.trendPct} />, sub: "sitelerin en ucuzu, ilk hafta → son hafta" },
        { label: "Müsaitlik", value: pct(S.availableRate), sub: S.avgDiscount ? `ortalama indirim %${Math.round(S.avgDiscount)}` : "" },
        { label: "Veri aralığı", value: S.firstAt ? `${fmtDay(S.firstAt)}` : "—", sub: S.lastAt ? `→ ${fmtDay(S.lastAt)}` : "" },
      ]} />}
      <h4 style={{ margin: "8px 0 8px" }}>Günlük aktivite</h4>
      <Fade loading={use.loading}>{use.loading && !use.data ? <Skeleton h={180} /> : <Columns items={days} height={180} emptyText="Bu dönemde kullanım kaydı yok" />}</Fade>
      <div className="muted small" style={{ marginTop: 4 }}>Gün başına anlık + planlı + API aramaları toplamı.</div>
      {movers.length > 0 && <div style={{ marginTop: 18 }}>
        <h4 style={{ marginBottom: 8 }}>Dönemde en çok değişen oteller</h4>
        <div className="muted small" style={{ marginBottom: 8 }}>Sitelerin en ucuz fiyatı, dönemin ilk ve son gözlemi arasında.</div>
        <DataTable dense rows={movers.map((m) => ({ id: m.hotelId, ...m }))} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "hotelName", title: "Otel", primary: true, render: (m) => m.hotelName || m.hotelId },
          { key: "first", title: "İlk", render: (m) => fmtTL(m.first) },
          { key: "last", title: "Son", render: (m) => fmtTL(m.last) },
          { key: "changePct", title: "Değişim", render: (m) => <Delta pct={m.changePct} />, sortValue: (m) => m.changePct },
        ]} />
      </div>}
    </>
  );
}
