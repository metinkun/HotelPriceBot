import React, { useEffect, useMemo, useState } from "react";
import { api, fmtDay, fmtDate } from "../api.js";
import { PageHeader, Card, Field, Select, Tabs, Alert, Skeleton, DataTable, Button, SearchDetailModal, ReportsView, ScopeBar, Kpis, HBar, Columns, Delta, chartColor, useIsDark, defaultScope, scopeQuery, qs, fmtTL, fmtNum, useToast } from "@kit";
import { navigate } from "../App.jsx";

// Admin raporlari: musteri secimi + musteri raporlari (portaldaki ile ayni) + sistem geneli sekme. Hash: #reports/<clientId|system>/<sekme>
export default function Reports({ param, extra }) {
  const toast = useToast();
  const [clients, setClients] = useState(null);
  const [detail, setDetail] = useState(null);
  const system = param === "system";
  const clientId = !system && param ? Number(param) : 0;
  useEffect(() => { api("/api/admin/clients").then((l) => { setClients(l); if (!param && l.length) navigate("reports", l[0].id); }).catch((e) => toast.error(e.message)); }, []);
  const openSearch = async (id) => { try { setDetail(await api(`/api/admin/searches/${id}`)); } catch (e) { toast.error(e.message); } };
  const go = (cid, tab) => { location.hash = `reports/${cid}${tab ? "/" + tab : ""}`; };
  return (
    <div>
      <PageHeader title="Raporlar" description="Müşteri bazında fiyat geçmişi, site ve otel karşılaştırmaları; sistem genelinde kullanım ve site performansı."
        actions={<div className="sr-row center" style={{ gap: 10 }}>
          <Field label="Müşteri" inline><Select value={system ? "system" : clientId || ""} onChange={(e) => go(e.target.value)} style={{ minWidth: 240 }}>
            <option value="system">— Sistem geneli —</option>
            {(clients || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select></Field>
          {clientId > 0 && <Button variant="secondary" icon="users" onClick={() => navigate("clientdetail", clientId)}>Müşteri detayı</Button>}
        </div>} />
      {clients === null ? <Skeleton h={300} /> : system ? <SystemReport /> : clientId > 0 ? (
        <ReportsView key={clientId} api={api} base="/api/admin/reports" extra={{ clientId }} tab={extra || "history"} onTab={(t) => go(clientId, t)} onOpenSearch={openSearch}
          emptyAction={<Button icon="plus" onClick={() => navigate("clientdetail", clientId)}>Müşteriye otel bağla</Button>} />
      ) : <Alert tone="info">Müşteri seçin.</Alert>}
      <SearchDetailModal data={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function SystemReport() {
  const dark = useIsDark();
  const [scope, setScope] = useState(defaultScope);
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const sq = scopeQuery(scope, null);
  useEffect(() => { setLoading(true); api(`/api/admin/reports/system?${qs(sq)}`).then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false)); }, [sq.from, sq.to, sq.source]);
  const S = data?.summary;
  const days = useMemo(() => {
    const m = new Map(); (data?.usage || []).forEach((d) => { const o = m.get(d.day) || { total: 0, siteCalls: 0 }; o.total += d.searches + d.scheduledRuns + d.apiJobs; o.siteCalls += d.siteCalls; m.set(d.day, o); });
    return [...m.entries()].sort().map(([k, v]) => ({ t: k, label: fmtDay(k).replace(/\s\d{4}$/, ""), title: fmtDay(k), value: v.total, sub: `${v.siteCalls} site çağrısı` }));
  }, [data]);
  const perClient = useMemo(() => {
    const m = new Map(); (data?.usage || []).forEach((d) => { const o = m.get(d.clientId) || { clientId: d.clientId, client: d.client, searches: 0, scheduledRuns: 0, apiJobs: 0, siteCalls: 0 }; o.searches += d.searches; o.scheduledRuns += d.scheduledRuns; o.apiJobs += d.apiJobs; o.siteCalls += d.siteCalls; m.set(d.clientId, o); });
    return [...m.values()].sort((a, b) => b.siteCalls - a.siteCalls);
  }, [data]);
  const stats = (data?.providerStats || []).filter((s) => s.observations > 0);
  const pct = (v) => (v == null ? "—" : Math.round(v) + "%");
  return (
    <Card>
      <ScopeBar scope={scope} onChange={setScope} />
      {err && <Alert tone="bad">{err}</Alert>}
      {S && <Kpis items={[
        { label: "Arama", value: fmtNum(S.searches), sub: `${S.scheduledSearches} planlı · ${S.instantSearches} anlık/API` },
        { label: "Fiyat gözlemi", value: fmtNum(S.observations), sub: `${S.hotels} otel · ${S.providers} site` },
        { label: "Aktif müşteri", value: fmtNum(perClient.length), sub: "dönemde kullanım kaydı olan" },
        { label: "En ucuz çıkan site", value: S.cheapestLabel || "—", sub: S.cheapestRate ? `%${Math.round(S.cheapestRate)}` : "" },
        { label: "Genel müsaitlik", value: pct(S.availableRate), sub: S.avgDiscount ? `ortalama indirim %${Math.round(S.avgDiscount)}` : "" },
        { label: "Fiyat eğilimi", value: <Delta pct={S.trendPct} />, sub: "ilk hafta → son hafta" },
      ]} />}
      <div className="sr-grid cols-2" style={{ marginTop: 6 }}>
        <div>
          <h4 style={{ marginBottom: 8 }}>Günlük arama (tüm müşteriler)</h4>
          <div style={{ opacity: loading ? 0.5 : 1 }}>{loading && !data ? <Skeleton h={180} /> : <Columns items={days} height={180} emptyText="Kullanım kaydı yok" />}</div>
        </div>
        <div>
          <h4 style={{ marginBottom: 8 }}>Site çağrısı — müşteri bazında</h4>
          <HBar items={perClient.slice(0, 10).map((c, i) => ({ key: String(c.clientId), label: c.client || `#${c.clientId}`, value: c.siteCalls, sub: `${c.searches + c.scheduledRuns + c.apiJobs} arama`, color: chartColor("etstur", 0, dark).color }))} emptyText="Kullanım kaydı yok" onClick={(it) => { location.hash = `reports/${it.key}`; }} />
        </div>
      </div>
      <div className="sr-grid cols-2" style={{ marginTop: 18 }}>
        <div>
          <h4 style={{ marginBottom: 8 }}>En çok sorgulanan oteller</h4>
          <HBar items={(data?.topHotels || []).slice(0, 10).map((h) => ({ key: h.key, label: h.label || h.key, value: h.n, color: chartColor("gezinomi", 0, dark).color }))} format={(v) => fmtNum(v)} emptyText="Gözlem yok" />
        </div>
        <div>
          <h4 style={{ marginBottom: 8 }}>En ucuz olma oranı — siteler</h4>
          <HBar items={stats.map((s) => ({ key: s.provider, label: s.label, value: s.cheapestRate, sub: `${s.observations} gözlem` })).sort((a, b) => b.value - a.value)} format={pct} max={100} emptyText="Gözlem yok" />
        </div>
      </div>
      <div style={{ marginTop: 18 }}>
        <h4 style={{ marginBottom: 8 }}>Site performansı</h4>
        <DataTable dense rows={stats} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" columns={[
          { key: "label", title: "Site", primary: true, render: (s) => <span className="sr-row center" style={{ gap: 6 }}><span className="sr-swatch" style={{ background: chartColor(s.provider, 0, dark).color }} />{s.label}</span> },
          { key: "observations", title: "Gözlem", render: (s) => s.observations },
          { key: "priced", title: "Fiyatlı", render: (s) => `${s.priced} (${pct(s.observations ? (s.priced / s.observations) * 100 : 0)})` },
          { key: "availableRate", title: "Müsait", render: (s) => pct(s.availableRate), hideOnMobile: true },
          { key: "errors", title: "Hata", render: (s) => s.errors, sortValue: (s) => s.errors },
          { key: "cheapestRate", title: "En ucuz", render: (s) => `${s.cheapestCount} (${pct(s.cheapestRate)})`, sortValue: (s) => s.cheapestRate },
          { key: "avgDurationMs", title: "Yanıt", render: (s) => (s.avgDurationMs ? (s.avgDurationMs / 1000).toFixed(1) + " sn" : "—"), sortValue: (s) => s.avgDurationMs },
          { key: "lastAt", title: "Son gözlem", render: (s) => fmtDate(s.lastAt), hideOnMobile: true },
        ]} />
      </div>
      <div style={{ marginTop: 18 }}>
        <h4 style={{ marginBottom: 8 }}>Müşteri bazında kullanım</h4>
        <DataTable dense rows={perClient.map((c) => ({ id: c.clientId, ...c }))} pageSize={0} maxHeight="min(560px, max(320px, calc(100vh - 280px)))" onRowClick={(c) => { location.hash = `reports/${c.clientId}`; }} columns={[
          { key: "client", title: "Müşteri", primary: true, render: (c) => c.client || `#${c.clientId}` },
          { key: "searches", title: "Anlık", render: (c) => c.searches },
          { key: "scheduledRuns", title: "Planlı", render: (c) => c.scheduledRuns },
          { key: "apiJobs", title: "API", render: (c) => c.apiJobs },
          { key: "siteCalls", title: "Site çağrısı", render: (c) => fmtNum(c.siteCalls), sortValue: (c) => c.siteCalls },
        ]} />
      </div>
    </Card>
  );
}
