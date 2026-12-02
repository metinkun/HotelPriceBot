import React from "react";
import { api } from "../api.js";
import { PageHeader, Button, ReportsView } from "@kit";

// Raporlar: arama gecmisinden turetilen grafikler. Hash: #reports/<sekme>
export default function Reports({ param, navigate }) {
  const tab = param || "history";
  return (
    <div>
      <PageHeader title="Raporlar" description="Planlı ve anlık aramalarınızdan derlenen fiyat, site ve otel raporları. Üstteki dönem ve kaynak filtresi tüm sekmeleri kapsar; bir noktaya tıklayınca ilgili arama açılır."
        actions={<Button variant="secondary" icon="calendar" onClick={() => navigate("schedules")}>Planlı aramalar</Button>} />
      <ReportsView api={api} base="/api/portal/reports" tab={tab} onTab={(t) => navigate("reports", t)} onOpenSearch={(id) => navigate("history", id)}
        emptyAction={<Button icon="plus" onClick={() => navigate("hotels")}>Otel ekle</Button>} />
    </div>
  );
}
