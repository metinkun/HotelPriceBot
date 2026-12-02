package reports

import (
	"encoding/json"
	"testing"
	"time"

	"pricebot/internal/db"
)

func mkSearch(id int64, at time.Time, sched *int, prices map[string]float64) db.Search {
	results := []map[string]any{}
	for p, v := range prices {
		avail := v > 0
		var price any = v
		if !avail {
			price = nil
		}
		results = append(results, map[string]any{"provider": p, "found": true, "durationMs": 900, "price": map[string]any{"available": avail, "price": price, "listPrice": v * 1.5, "discountRate": 33, "roomName": "Standart", "boardType": "HD",
			"rooms": []map[string]any{{"roomName": "Standart", "boardType": "HD", "price": v, "listPrice": v * 1.5, "discountRate": 33, "available": avail, "status": "available"}, {"roomName": "Suit", "boardType": "HD", "price": v * 1.4, "available": true, "status": "available"}}}})
	}
	res := map[string]any{"checkIn": "2026-12-15", "checkOut": "2026-12-18", "hotels": []map[string]any{{"hotelId": "ext_1", "hotelName": "Otel A", "status": "done", "result": map[string]any{"checkIn": "2026-12-15", "checkOut": "2026-12-18", "results": results, "errors": []map[string]any{{"provider": "tatilbudur", "error": "403"}}}}}}
	rb, _ := json.Marshal(res)
	qb, _ := json.Marshal(map[string]any{"kind": "prices", "adults": 2, "hotelIds": []string{"ext_1"}, "checkIn": "2026-12-15", "checkOut": "2026-12-18"})
	return db.Search{ID: id, ClientID: 2, ScheduleID: sched, Kind: "prices", Request: qb, Result: rb, Status: "done", CreatedAt: at}
}

func TestObservationsAndSeries(t *testing.T) {
	one := 1
	t0 := time.Date(2026, 11, 1, 10, 0, 0, 0, time.UTC)
	searches := []db.Search{
		mkSearch(1, t0, &one, map[string]float64{"etstur": 30000, "jolly": 31000, "setur": 0}),
		mkSearch(2, t0.Add(7*24*time.Hour), &one, map[string]float64{"etstur": 33000, "jolly": 29000, "setur": 35000}),
		mkSearch(3, t0.Add(14*24*time.Hour), nil, map[string]float64{"etstur": 36000, "jolly": 37000, "setur": 34000}),
	}
	obs := Observations(searches, map[string]string{"ext_1": "Otel A"})
	if len(obs) != 12 { // 3 arama x (3 site + 1 hata)
		t.Fatalf("12 gozlem bekleniyordu: %d", len(obs))
	}
	if obs[0].Nights != 3 || obs[0].HotelName != "Otel A" || obs[0].Source != "scheduled" {
		t.Fatalf("gozlem alanlari: %+v", obs[0])
	}
	sched := Apply(obs, Filter{Source: "scheduled"})
	if len(sched) != 8 {
		t.Fatalf("planli 8 bekleniyordu: %d", len(sched))
	}
	labels := map[string]string{"etstur": "Etstur"}
	series := SeriesBy(obs, func(o Observation) (string, string) { return o.Provider, labels[o.Provider] }, "searched", "total", false)
	if len(series) != 3 || series[0].Key != "etstur" || series[0].Count != 3 || *series[0].Min != 30000 || *series[0].Max != 36000 || *series[0].Last != 36000 {
		t.Fatalf("etstur serisi: %+v", series[0])
	}
	nightly := SeriesBy(obs, func(o Observation) (string, string) { return o.Provider, o.Provider }, "checkin", "nightly", false)
	if *nightly[0].Points[0].V != 10000 || nightly[0].Points[0].T != "2026-12-15" {
		t.Fatalf("gecelik/checkin: %+v", nightly[0].Points[0])
	}
	stats := ProviderStats(obs, labels)
	// en ucuz: arama1 etstur, arama2 jolly, arama3 setur -> her biri 1
	for _, st := range stats {
		if st.Provider == "tatilbudur" {
			if st.Errors != 3 || st.Observations != 3 {
				t.Fatalf("tatilbudur hata sayisi: %+v", st)
			}
			continue
		}
		if st.CheapestCount != 1 {
			t.Fatalf("%s en ucuz sayisi 1 olmali: %+v", st.Provider, st)
		}
		if st.Provider == "setur" && (st.Priced != 2 || st.AvailableRate != 100) {
			t.Fatalf("setur fiyatli/musait: %+v", st)
		}
	}
	mins := MinPerSearch(obs)
	if len(mins) != 3 || *mins[0].Price != 30000 || mins[0].Provider != "etstur" || mins[1].Provider != "jolly" || mins[2].Provider != "setur" {
		t.Fatalf("en ucuz: %+v", mins)
	}
	latest := LatestPerProvider(Apply(obs, Filter{HotelID: "ext_1"}), labels)
	if latest[0].Provider != "setur" || *latest[0].Price != 34000 || latest[len(latest)-1].Provider != "tatilbudur" {
		t.Fatalf("son gozlem sirasi: %+v", latest)
	}
	rooms := RoomSeries(Apply(obs, Filter{HotelID: "ext_1", Providers: map[string]bool{"etstur": true}}), "searched")
	if len(rooms) != 2 || rooms[0].Key != "Standart · HD" || rooms[0].Count != 3 {
		t.Fatalf("oda serileri: %+v", rooms)
	}
	sum := Summarize(obs, labels)
	if sum.Searches != 3 || sum.Hotels != 1 || sum.Providers != 4 || sum.Scheduled != 2 || sum.Instant != 1 || sum.TrendPct == nil {
		t.Fatalf("ozet: %+v", sum)
	}
	// trend: ilk min 30000 -> son min 34000 = +13.3
	if *sum.TrendPct != 13.3 {
		t.Fatalf("trend %v", *sum.TrendPct)
	}
}
