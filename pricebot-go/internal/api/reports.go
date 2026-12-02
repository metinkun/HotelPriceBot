package api

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"pricebot/internal/apperr"
	"pricebot/internal/auth"
	"pricebot/internal/db"
	"pricebot/internal/reports"
)

// ---- Raporlar: arama gecmisinden fiyat gozlemleri (portal + admin) ----

type reportScope struct {
	clientID   *int
	from, to   time.Time
	source     string
	scheduleID *int
	kind       string
	providers  map[string]bool
}

// scopeFrom sorgu parametrelerinden kapsam: from/to (YYYY-MM-DD, varsayilan son 90 gun), source, scheduleId, kind, providers.
func scopeFrom(r *http.Request, clientID *int) (reportScope, error) {
	q := r.URL.Query()
	loc := istanbul()
	now := time.Now().In(loc)
	to := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc).Add(24 * time.Hour)
	from := to.Add(-90 * 24 * time.Hour)
	if v := q.Get("from"); v != "" {
		d, err := parseDay(v, "from")
		if err != nil {
			return reportScope{}, err
		}
		from = time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, loc)
	}
	if v := q.Get("to"); v != "" {
		d, err := parseDay(v, "to")
		if err != nil {
			return reportScope{}, err
		}
		to = time.Date(d.Year(), d.Month(), d.Day(), 0, 0, 0, 0, loc).Add(24 * time.Hour)
	}
	if !to.After(from) {
		return reportScope{}, apperr.BadRequestf("to, from'dan sonra olmali")
	}
	if to.Sub(from) > 400*24*time.Hour {
		return reportScope{}, apperr.BadRequestf("Tarih araligi en fazla 400 gun olabilir")
	}
	sc := reportScope{clientID: clientID, from: from, to: to, source: strings.ToLower(q.Get("source")), scheduleID: optInt(q.Get("scheduleId")), kind: strings.ToLower(q.Get("kind"))}
	if sc.source != "" && sc.source != "all" && sc.source != "scheduled" && sc.source != "instant" {
		return reportScope{}, apperr.BadRequestf("source all | scheduled | instant olmali")
	}
	if sc.kind == "" {
		sc.kind = "prices"
	} else if sc.kind == "all" {
		sc.kind = ""
	} else if sc.kind != "prices" && sc.kind != "packages" {
		return reportScope{}, apperr.BadRequestf("kind prices | packages | all olmali")
	}
	if ps := normalizeProviders(parseProviderList(q.Get("providers"))); len(ps) > 0 {
		sc.providers = map[string]bool{}
		for _, p := range ps {
			sc.providers[p] = true
		}
	}
	return sc, nil
}

// loadObservations kapsamdaki aramalari gozleme cevirir.
func (s *Server) loadObservations(ctx context.Context, sc reportScope) ([]reports.Observation, error) {
	list, err := s.db.ListSearchesRange(ctx, sc.clientID, sc.from, sc.to, sc.scheduleID, sc.kind, 3000)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	if metas, err := s.db.ListHotelMeta(ctx); err == nil {
		for id, m := range metas {
			if m.Name != nil {
				names[id] = *m.Name
			}
		}
	}
	obs := reports.Observations(list, names)
	f := reports.Filter{Source: sc.source, Providers: sc.providers}
	return reports.Apply(obs, f), nil
}

func (s *Server) reportScopeOrErr(w http.ResponseWriter, r *http.Request, clientID *int) (reportScope, []reports.Observation, bool) {
	sc, err := scopeFrom(r, clientID)
	if err != nil {
		writeError(w, r, err)
		return sc, nil, false
	}
	obs, err := s.loadObservations(r.Context(), sc)
	if err != nil {
		writeError(w, r, err)
		return sc, nil, false
	}
	return sc, obs, true
}

func axisMetric(r *http.Request) (string, string) {
	q := r.URL.Query()
	axis := q.Get("axis")
	if axis != "checkin" {
		axis = "searched"
	}
	metric := q.Get("metric")
	switch metric {
	case "nightly", "list", "discount":
	default:
		metric = "total"
	}
	return axis, metric
}

// firstHotelOf musterinin ilk oteli (varsayilan secim).
func (s *Server) firstHotelOf(ctx context.Context, clientID int) string {
	links, _ := s.db.ListClientHotels(ctx, clientID)
	if len(links) == 0 {
		return ""
	}
	// eski->yeni: ilk eklenen
	sort.SliceStable(links, func(i, j int) bool { return links[i].CreatedAt.Before(links[j].CreatedAt) })
	return links[0].InternalHotelID
}

// ---- Uclar (musteri kapsaminda ortak) ----

// filters: oteller, siteler, planli aramalar, veri araligi
func (s *Server) reportFilters(w http.ResponseWriter, r *http.Request, clientID int) {
	links, _ := s.db.ListClientHotels(r.Context(), clientID)
	metas, _ := s.db.ListHotelMeta(r.Context())
	hotels := []map[string]any{}
	for _, l := range links {
		name := l.InternalHotelID
		if m, ok := metas[l.InternalHotelID]; ok && m.Name != nil {
			name = *m.Name
		}
		if l.Label != nil && *l.Label != "" {
			name = name + " (" + *l.Label + ")"
		}
		hotels = append(hotels, map[string]any{"hotelId": l.InternalHotelID, "name": name})
	}
	sort.SliceStable(hotels, func(i, j int) bool { return hotels[i]["name"].(string) < hotels[j]["name"].(string) })
	provs := []map[string]any{}
	labels := s.providerLabels()
	for _, n := range s.reg.Names() {
		label := labels[n]
		if label == "" {
			label = s.siteLabel(n)
		}
		provs = append(provs, map[string]any{"name": n, "label": label, "enabled": s.sites == nil || s.sites.Enabled(n)})
	}
	schedules, _ := s.db.ListSchedules(r.Context(), clientID)
	first, last, n, _ := s.db.SearchDateBounds(r.Context(), &clientID)
	var c *db.Client
	if cc, err := s.db.GetClient(r.Context(), clientID); err == nil {
		c = cc
	}
	out := map[string]any{"hotels": hotels, "providers": provs, "schedules": schedules, "searches": n, "defaultHotelId": s.firstHotelOf(r.Context(), clientID)}
	if first != nil {
		out["dataFrom"] = first.Format("2006-01-02")
	}
	if last != nil {
		out["dataTo"] = last.Format("2006-01-02")
	}
	if c != nil {
		out["client"] = map[string]any{"id": c.ID, "name": c.Name, "kind": c.Kind, "ownHotelId": c.OwnHotelID}
	}
	writeJSON(w, 200, out)
}

// price-history: bir otelin site basina fiyat serisi
func (s *Server) reportPriceHistory(w http.ResponseWriter, r *http.Request, clientID int) {
	sc, obs, ok := s.reportScopeOrErr(w, r, &clientID)
	if !ok {
		return
	}
	hotelID := strings.TrimSpace(r.URL.Query().Get("hotelId"))
	if hotelID == "" {
		hotelID = s.firstHotelOf(r.Context(), clientID)
	}
	axis, metric := axisMetric(r)
	obs = reports.Apply(obs, reports.Filter{HotelID: hotelID, Adults: atoiDefault(r.URL.Query().Get("adults"), 0), Nights: atoiDefault(r.URL.Query().Get("nights"), 0)})
	labels := s.providerLabels()
	series := reports.SeriesBy(obs, func(o reports.Observation) (string, string) { return o.Provider, labels[o.Provider] }, axis, metric, false)
	stats := reports.ProviderStats(obs, labels)
	mins := reports.SeriesBy(reports.MinPerSearch(obs), func(o reports.Observation) (string, string) { return "min", "Sitelerin en ucuzu" }, axis, metric, false)
	var minSeries *reports.Series
	if len(mins) > 0 {
		minSeries = &mins[0]
	}
	hotelName := ""
	runs := map[int64]bool{}
	for _, o := range obs {
		if hotelName == "" {
			hotelName = o.HotelName
		}
		runs[o.SearchID] = true
	}
	out := map[string]any{"hotelId": hotelID, "hotelName": hotelName, "axis": axis, "metric": metric, "from": sc.from.Format("2006-01-02"), "to": sc.to.Add(-time.Second).Format("2006-01-02"),
		"series": series, "cheapest": minSeries, "providerStats": stats, "observations": len(obs), "runs": len(runs)}
	// Plan kapsamı: grafik tek bir planlı aramaya daraltılmışsa adı ve durumu da döner (başlıkta gösterilir)
	if sc.scheduleID != nil {
		out["scheduleId"] = *sc.scheduleID
		if sch, err := s.db.GetSchedule(r.Context(), clientID, *sc.scheduleID); err == nil && sch != nil {
			out["schedule"] = map[string]any{"id": sch.ID, "name": sch.Name, "isActive": sch.IsActive, "kind": sch.Kind}
		}
	}
	writeJSON(w, 200, out)
}

// compare: bir otelde site karsilastirmasi (son gozlem + donem istatistikleri)
func (s *Server) reportCompare(w http.ResponseWriter, r *http.Request, clientID int) {
	_, obs, ok := s.reportScopeOrErr(w, r, &clientID)
	if !ok {
		return
	}
	hotelID := strings.TrimSpace(r.URL.Query().Get("hotelId"))
	if hotelID == "" {
		hotelID = s.firstHotelOf(r.Context(), clientID)
	}
	obs = reports.Apply(obs, reports.Filter{HotelID: hotelID})
	labels := s.providerLabels()
	writeJSON(w, 200, map[string]any{"hotelId": hotelID, "latest": reports.LatestPerProvider(obs, labels), "providerStats": reports.ProviderStats(obs, labels), "observations": len(obs)})
}

// hotels: birden fazla otel, tek site veya sitelerin en ucuzu
func (s *Server) reportHotels(w http.ResponseWriter, r *http.Request, clientID int) {
	sc, obs, ok := s.reportScopeOrErr(w, r, &clientID)
	if !ok {
		return
	}
	q := r.URL.Query()
	ids := map[string]bool{}
	for _, h := range strings.Split(q.Get("hotelIds"), ",") {
		if h = strings.TrimSpace(h); h != "" {
			ids[h] = true
		}
	}
	axis, metric := axisMetric(r)
	prov := strings.ToLower(strings.TrimSpace(q.Get("provider")))
	f := reports.Filter{HotelIDs: ids}
	if prov != "" && prov != "min" {
		f.Providers = map[string]bool{prov: true}
	}
	obs = reports.Apply(obs, f)
	if prov == "" || prov == "min" {
		obs = reports.MinPerSearch(obs)
	}
	series := reports.SeriesBy(obs, func(o reports.Observation) (string, string) { return o.HotelID, o.HotelName }, axis, metric, false)
	writeJSON(w, 200, map[string]any{"provider": prov, "axis": axis, "metric": metric, "from": sc.from.Format("2006-01-02"), "series": series, "observations": len(obs)})
}

// rooms: otel + site icin oda/pansiyon serileri
func (s *Server) reportRooms(w http.ResponseWriter, r *http.Request, clientID int) {
	_, obs, ok := s.reportScopeOrErr(w, r, &clientID)
	if !ok {
		return
	}
	q := r.URL.Query()
	hotelID := strings.TrimSpace(q.Get("hotelId"))
	if hotelID == "" {
		hotelID = s.firstHotelOf(r.Context(), clientID)
	}
	prov := strings.ToLower(strings.TrimSpace(q.Get("provider")))
	f := reports.Filter{HotelID: hotelID}
	if prov != "" {
		f.Providers = map[string]bool{prov: true}
	}
	obs = reports.Apply(obs, f)
	axis, _ := axisMetric(r)
	series := reports.RoomSeries(obs, axis)
	// son gozlemdeki oda listesi
	var latestRooms any
	for i := len(obs) - 1; i >= 0; i-- {
		if len(obs[i].Rooms) > 0 {
			latestRooms = map[string]any{"at": obs[i].At, "searchId": obs[i].SearchID, "checkIn": obs[i].CheckIn, "checkOut": obs[i].CheckOut, "rooms": obs[i].Rooms}
			break
		}
	}
	writeJSON(w, 200, map[string]any{"hotelId": hotelID, "provider": prov, "axis": axis, "series": series, "latest": latestRooms, "observations": len(obs)})
}

// sites: site performansi + musaitlik
func (s *Server) reportSites(w http.ResponseWriter, r *http.Request, clientID *int) {
	_, obs, ok := s.reportScopeOrErr(w, r, clientID)
	if !ok {
		return
	}
	if h := strings.TrimSpace(r.URL.Query().Get("hotelId")); h != "" {
		obs = reports.Apply(obs, reports.Filter{HotelID: h})
	}
	writeJSON(w, 200, map[string]any{"providerStats": reports.ProviderStats(obs, s.providerLabels()), "observations": len(obs)})
}

// usage: gunluk kullanim
func (s *Server) reportUsage(w http.ResponseWriter, r *http.Request, clientID *int) {
	sc, err := scopeFrom(r, clientID)
	if err != nil {
		writeError(w, r, err)
		return
	}
	rows, err := s.db.ClientDailyRange(r.Context(), sc.from, sc.to, clientID)
	if err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"from": sc.from.Format("2006-01-02"), "to": sc.to.Add(-time.Second).Format("2006-01-02"), "days": rows})
}

// summary: donem KPI'lari
func (s *Server) reportSummary(w http.ResponseWriter, r *http.Request, clientID *int) {
	sc, obs, ok := s.reportScopeOrErr(w, r, clientID)
	if !ok {
		return
	}
	if h := strings.TrimSpace(r.URL.Query().Get("hotelId")); h != "" {
		obs = reports.Apply(obs, reports.Filter{HotelID: h})
	}
	sum := reports.Summarize(obs, s.providerLabels())
	writeJSON(w, 200, map[string]any{"from": sc.from.Format("2006-01-02"), "to": sc.to.Add(-time.Second).Format("2006-01-02"), "summary": sum})
}

// ---- Portal sarmalayicilari ----

func (s *Server) portalReportFilters(w http.ResponseWriter, r *http.Request) {
	s.reportFilters(w, r, auth.From(r.Context()).ClientID)
}
func (s *Server) portalReportPriceHistory(w http.ResponseWriter, r *http.Request) {
	s.reportPriceHistory(w, r, auth.From(r.Context()).ClientID)
}
func (s *Server) portalReportCompare(w http.ResponseWriter, r *http.Request) {
	s.reportCompare(w, r, auth.From(r.Context()).ClientID)
}
func (s *Server) portalReportHotels(w http.ResponseWriter, r *http.Request) {
	s.reportHotels(w, r, auth.From(r.Context()).ClientID)
}
func (s *Server) portalReportRooms(w http.ResponseWriter, r *http.Request) {
	s.reportRooms(w, r, auth.From(r.Context()).ClientID)
}
func (s *Server) portalReportSites(w http.ResponseWriter, r *http.Request) {
	id := auth.From(r.Context()).ClientID
	s.reportSites(w, r, &id)
}
func (s *Server) portalReportUsage(w http.ResponseWriter, r *http.Request) {
	id := auth.From(r.Context()).ClientID
	s.reportUsage(w, r, &id)
}
func (s *Server) portalReportSummary(w http.ResponseWriter, r *http.Request) {
	id := auth.From(r.Context()).ClientID
	s.reportSummary(w, r, &id)
}

// ---- Admin sarmalayicilari (?clientId=; bos = sistem geneli, yalnizca sites/usage/summary icin) ----

func adminClientParam(w http.ResponseWriter, r *http.Request, required bool) (*int, bool) {
	v := strings.TrimSpace(r.URL.Query().Get("clientId"))
	if v == "" {
		if required {
			badRequest(w, "clientId zorunlu")
			return nil, false
		}
		return nil, true
	}
	id := optInt(v)
	if id == nil || *id <= 0 {
		badRequest(w, "clientId gecersiz")
		return nil, false
	}
	return id, true
}

func (s *Server) adminReportFilters(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, true); ok {
		s.reportFilters(w, r, *id)
	}
}
func (s *Server) adminReportPriceHistory(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, true); ok {
		s.reportPriceHistory(w, r, *id)
	}
}
func (s *Server) adminReportCompare(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, true); ok {
		s.reportCompare(w, r, *id)
	}
}
func (s *Server) adminReportHotels(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, true); ok {
		s.reportHotels(w, r, *id)
	}
}
func (s *Server) adminReportRooms(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, true); ok {
		s.reportRooms(w, r, *id)
	}
}
func (s *Server) adminReportSites(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, false); ok {
		s.reportSites(w, r, id)
	}
}
func (s *Server) adminReportUsage(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, false); ok {
		s.reportUsage(w, r, id)
	}
}
func (s *Server) adminReportSummary(w http.ResponseWriter, r *http.Request) {
	if id, ok := adminClientParam(w, r, false); ok {
		s.reportSummary(w, r, id)
	}
}

// system: musteri bazinda kullanim, site performansi, en cok sorgulanan oteller/siteler
func (s *Server) adminReportSystem(w http.ResponseWriter, r *http.Request) {
	sc, obs, ok := s.reportScopeOrErr(w, r, nil)
	if !ok {
		return
	}
	rows, _ := s.db.ClientDailyRange(r.Context(), sc.from, sc.to, nil)
	clients, _ := s.db.ListClients(r.Context(), "")
	cname := map[int]string{}
	for _, c := range clients {
		cname[c.ID] = c.Name
	}
	usage := []map[string]any{}
	for _, d := range rows {
		usage = append(usage, map[string]any{"day": d.Day.Format("2006-01-02"), "clientId": d.ClientID, "client": cname[d.ClientID], "searches": d.Searches, "scheduledRuns": d.ScheduledRuns, "apiJobs": d.APIJobs, "siteCalls": d.SiteCalls})
	}
	type cnt struct {
		Key   string `json:"key"`
		Label string `json:"label"`
		N     int    `json:"n"`
	}
	hc := map[string]*cnt{}
	cc := map[int]*cnt{}
	for _, o := range obs {
		if h, ok := hc[o.HotelID]; ok {
			h.N++
		} else {
			hc[o.HotelID] = &cnt{Key: o.HotelID, Label: o.HotelName, N: 1}
		}
		if c, ok := cc[o.ClientID]; ok {
			c.N++
		} else {
			cc[o.ClientID] = &cnt{Key: strings.TrimSpace(strconv.Itoa(o.ClientID)), Label: cname[o.ClientID], N: 1}
		}
	}
	top := func(m map[string]*cnt) []cnt {
		out := []cnt{}
		for _, v := range m {
			out = append(out, *v)
		}
		sort.SliceStable(out, func(i, j int) bool { return out[i].N > out[j].N })
		if len(out) > 15 {
			out = out[:15]
		}
		return out
	}
	cm := map[string]*cnt{}
	for k, v := range cc {
		cm[strconv.Itoa(k)] = v
	}
	writeJSON(w, 200, map[string]any{"from": sc.from.Format("2006-01-02"), "to": sc.to.Add(-time.Second).Format("2006-01-02"),
		"usage": usage, "providerStats": reports.ProviderStats(obs, s.providerLabels()), "topHotels": top(hc), "topClients": top(cm), "summary": reports.Summarize(obs, s.providerLabels())})
}
