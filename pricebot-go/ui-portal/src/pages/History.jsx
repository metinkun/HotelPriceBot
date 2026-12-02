import React, { useEffect, useState } from "react";
import { api, fmtDate, parseReq } from "../api.js";
import { PageHeader, Card, DataTable, Badge, Alert, EmptyState, Button, SearchDetailModal, PriceHistoryPanel, statusTone, statusLabel } from "@kit";
import ResultTable from "./ResultTable.jsx";

/**
 * Arama gecmisi. Ustteki grafik ile alttaki liste iki yonlu baglidir:
 *  - listede satira tiklayinca: arama detayda acilir, grafik o satirin planina (veya "Tumu"ye) gecer ve nokta kesikli cizgiyle isaretlenir
 *  - grafikte noktaya tiklayinca: o arama listede secilir ve detayda acilir
 *  - "Kaynak" sutunundaki plan adina tiklayinca liste + grafik o plana filtrelenir (#history/s<planId>)
 */
export default function History({ me, param }) {
  const [list, setList] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState(null);
  const [err, setErr] = useState("");
  const [detail, setDetail] = useState(null);
  const schedFilter = param && String(param).startsWith("s") ? Number(String(param).slice(1)) : null;
  // Grafik kapsami (kontrollu): otel, plan (null = panel otomatik secer), secili arama
  const [hotelId, setHotelId] = useState("");
  const [scheduleId, setScheduleId] = useState(schedFilter ?? null);
  const [selectedSearchId, setSelectedSearchId] = useState(null);

  const load = () => Promise.all([api("/api/portal/searches?limit=100"), api("/api/portal/schedules").catch(() => [])]).then(([l, s]) => {
    setList(l); setSchedules(s);
    // #history/<aramaId> ile gelindiyse grafigi de o aramanin plan/oteline ayarla
    const row = param && !schedFilter ? l.find((x) => String(x.id) === String(param)) : null;
    if (row) { const ids = (parseReq(row.request).hotelIds || []).map(String); if (ids.length) setHotelId(ids[0]); setScheduleId(row.scheduleId ? row.scheduleId : ""); }
  }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  const open = async (id) => { try { setSel(await api("/api/portal/searches/" + id)); setSelectedSearchId(Number(id)); } catch (e) { setErr(e.message); } };
  useEffect(() => { load(); if (param && !schedFilter) open(param); }, []);
  useEffect(() => {
    if (!sel || sel.status === "done" || sel.status === "failed") return;
    const t = setTimeout(() => open(sel.id), 2000); return () => clearTimeout(t);
  }, [sel]);
  const req = (s) => parseReq(s.request);
  const when = (r) => (r.checkIn ? `${r.checkIn} → ${r.checkOut}` : `+${r.daysAhead} gün, ${r.nights} gece`);
  const schedName = (id) => schedules.find((x) => x.id === id)?.name || `Planlı arama #${id}`;

  // Satir secimi: detay + grafik kapsamini bu aramaya gore ayarla
  const selectRow = (s) => {
    open(s.id);
    const ids = (req(s).hotelIds || []).map(String);
    if (hotelId && ids.length && !ids.includes(String(hotelId))) setHotelId(ids[0]);
    setScheduleId(s.scheduleId ? s.scheduleId : "");
  };
  const rows = schedFilter ? list.filter((s) => s.scheduleId === schedFilter) : list;

  return (
    <div>
      <PageHeader title="Arama geçmişi" description="Anlık ve planlı aramaların sonuçları. Listeden bir arama seçin: detayı altta açılır, grafik o aramanın planına geçer ve noktası işaretlenir. Çift tıklayınca tüm detay ayrı pencerede açılır."
        actions={schedFilter ? <Button variant="secondary" icon="x" onClick={() => { location.hash = "history"; }}>"{schedName(schedFilter)}" filtresini kaldır</Button> : null} />
      {err && <Alert tone="bad">{err}</Alert>}
      <div style={{ marginBottom: 16 }}>
        <PriceHistoryPanel api={api} base="/api/portal/reports" compact hotelId={hotelId} onHotelChange={setHotelId} scheduleId={scheduleId} onScheduleChange={setScheduleId} selectedSearchId={selectedSearchId}
          onOpenSearch={(id) => { open(id); document.getElementById("history-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
          emptyAction={<Button size="sm" icon="plus" onClick={() => { location.hash = "hotels"; }}>Otel ekle</Button>} />
        <div className="muted small" style={{ marginTop: 6 }}>Daha fazla grafik ve filtre için <a href="#reports">Raporlar</a> sayfasına gidin.</div>
      </div>
      {/* Liste ve detay: her biri kendi icinde kayar (sayfa boyu uzamaz) */}
      <div className="sr-row start sr-pane-h" style={{ gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 360px", maxWidth: 480, minWidth: 0 }}>
          <DataTable dense rows={rows} loading={loading} pageSize={0} maxHeight="var(--pane-h)" selectedKey={sel?.id} onRowClick={selectRow} onRowDoubleClick={async (s) => { try { setDetail({ search: await api("/api/portal/searches/" + s.id) }); } catch (e) { setErr(e.message); } }}
            columns={[
              { key: "createdAt", title: "Arama", primary: true, render: (s) => fmtDate(s.createdAt), sub: (s) => { const r = req(s); return `${s.kind === "packages" ? "Paket" : "Otel"} · ${(r.hotelIds || []).length} otel · ${when(r)}`; } },
              { key: "status", title: "Durum", render: (s) => <Badge tone={statusTone(s.status)}>{statusLabel(s.status)}</Badge>, filterValue: (s) => statusLabel(s.status) },
              { key: "scheduleId", title: "Kaynak", hideOnMobile: true, filterValue: (s) => (s.scheduleId ? schedName(s.scheduleId) : "anlık"),
                render: (s) => (s.scheduleId
                  ? <a href={`#history/s${s.scheduleId}`} onClick={(e) => e.stopPropagation()} title="Bu planın tüm çalıştırmalarını listele ve grafiği bu plana daralt" style={{ textDecoration: "none" }}><Badge tone="info" dot={false}>{schedName(s.scheduleId)}</Badge></a>
                  : <Badge tone="neutral" dot={false}>anlık</Badge>) },
            ]}
            empty={{ icon: "history", title: "Kayıt yok", text: "Henüz arama yapılmadı." }} />
        </div>
        <div id="history-detail" style={{ flex: "2 1 520px", minWidth: 0 }}>
          {!sel ? <Card><EmptyState icon="search" title="Bir arama seçin" text="Detay ve karşılaştırma tablosu burada görünür." /></Card> : (
            <Card title={`Arama #${sel.id}`} subtitle={`${sel.result?.checkIn || ""} → ${sel.result?.checkOut || ""} · ${fmtDate(sel.createdAt)}`} actions={<><Badge tone={statusTone(sel.status)}>{statusLabel(sel.status)}</Badge>{sel.scheduleId && <Badge tone="info" dot={false}>{schedName(sel.scheduleId)}</Badge>}</>}>
              <div className="sr-pane-scroll" style={{ "--pane-h": "max(360px, calc(100vh - 290px))" }}>
                {sel.error && <Alert tone="bad">{sel.error}</Alert>}
                {sel.result ? <ResultTable result={sel.result} providers={me.providers} kind={sel.kind} ownHotelId={me.client?.kind === "otel" ? me.client?.ownHotelId : null} /> : <div className="muted">Sonuç bekleniyor…</div>}
              </div>
            </Card>
          )}
        </div>
      </div>
      <SearchDetailModal data={detail} onClose={() => setDetail(null)} labelOf={(n) => (me.providers.find((p) => p.name === n) || {}).label || n} ownHotelId={me.client?.kind === "otel" ? me.client?.ownHotelId : null} />
    </div>
  );
}
