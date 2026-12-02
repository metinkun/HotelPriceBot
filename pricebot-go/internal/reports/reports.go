// Package reports arama gecmisinden (searches) fiyat gozlemleri turetir ve grafik/rapor serilerine donusturur.
// Gozlem = (arama, otel, site). Tum raporlar bu listeden Go tarafinda uretilir (musteri basina veri kucuktur).
package reports

import (
	"encoding/json"
	"math"
	"sort"
	"strings"
	"time"

	"pricebot/internal/db"
	"pricebot/internal/types"
)

// Observation bir aramada bir otelin bir sitedeki fiyat gozlemi.
type Observation struct {
	SearchID   int64     `json:"searchId"`
	At         time.Time `json:"at"`
	ClientID   int       `json:"clientId"`
	ScheduleID *int      `json:"scheduleId,omitempty"`
	Source     string    `json:"source"` // scheduled | instant
	Kind       string    `json:"kind"`   // prices | packages
	HotelID    string    `json:"hotelId"`
	HotelName  string    `json:"hotelName"`
	Provider   string    `json:"provider"`
	CheckIn    string    `json:"checkIn"`
	CheckOut   string    `json:"checkOut"`
	Nights     int       `json:"nights"`
	Adults     int       `json:"adults"`
	Children   int       `json:"children"`
	Found      bool      `json:"found"`
	Available  bool      `json:"available"`
	Price      *float64  `json:"price"`
	ListPrice  *float64  `json:"listPrice,omitempty"`
	Discount   float64   `json:"discountRate"`
	RoomName   string    `json:"roomName,omitempty"`
	BoardType  string    `json:"boardType,omitempty"`
	Rooms      []types.RoomOffer
	DurationMs int64  `json:"durationMs"`
	Cached     bool   `json:"cached"`
	Err        string `json:"error,omitempty"`
}

type searchRequest struct {
	Kind      string   `json:"kind"`
	HotelIDs  []string `json:"hotelIds"`
	CheckIn   string   `json:"checkIn"`
	CheckOut  string   `json:"checkOut"`
	DaysAhead int      `json:"daysAhead"`
	Nights    int      `json:"nights"`
	Adults    int      `json:"adults"`
	Children  int      `json:"children"`
}

type storedResult struct {
	CheckIn  string `json:"checkIn"`
	CheckOut string `json:"checkOut"`
	Hotels   []struct {
		HotelID   string `json:"hotelId"`
		HotelName string `json:"hotelName"`
		Status    string `json:"status"`
		Result    *struct {
			CheckIn  string `json:"checkIn"`
			CheckOut string `json:"checkOut"`
			Results  []struct {
				Provider   string                 `json:"provider"`
				HotelName  *string                `json:"hotelName"`
				Found      bool                   `json:"found"`
				Price      *types.NormalizedPrice `json:"price"`
				DurationMs *int64                 `json:"durationMs"`
				Cached     bool                   `json:"cached"`
				// paket sonucu
				Available *bool `json:"available"`
				Rooms     []struct {
					RoomName string `json:"roomName"`
					Boards   []struct {
						BoardType    *string  `json:"boardType"`
						ListPrice    *float64 `json:"listPrice"`
						Price        *float64 `json:"price"`
						DiscountRate float64  `json:"discountRate"`
					} `json:"boards"`
				} `json:"rooms"`
				AirportCode string `json:"airportCode"`
			} `json:"results"`
			Errors []struct {
				Provider string `json:"provider"`
				Error    string `json:"error"`
			} `json:"errors"`
		} `json:"result"`
	} `json:"hotels"`
}

func nightsBetween(ci, co string) int {
	a, e1 := time.Parse("2006-01-02", ci)
	b, e2 := time.Parse("2006-01-02", co)
	if e1 != nil || e2 != nil {
		return 0
	}
	n := int(b.Sub(a).Hours() / 24)
	if n < 0 {
		return 0
	}
	return n
}

// Observations arama kayitlarini gozlem listesine cevirir. hotelNames (kimlik -> ad) bos olabilir.
func Observations(searches []db.Search, hotelNames map[string]string) []Observation {
	out := []Observation{}
	for _, s := range searches {
		if len(s.Result) == 0 {
			continue
		}
		var req searchRequest
		_ = json.Unmarshal(s.Request, &req)
		var res storedResult
		if err := json.Unmarshal(s.Result, &res); err != nil {
			continue
		}
		source := "instant"
		if s.ScheduleID != nil {
			source = "scheduled"
		}
		for _, h := range res.Hotels {
			if h.Result == nil {
				continue
			}
			ci, co := h.Result.CheckIn, h.Result.CheckOut
			if ci == "" {
				ci, co = res.CheckIn, res.CheckOut
			}
			if ci == "" {
				ci, co = req.CheckIn, req.CheckOut
			}
			nights := nightsBetween(ci, co)
			if nights == 0 {
				nights = req.Nights
			}
			name := h.HotelName
			if n, ok := hotelNames[h.HotelID]; ok && n != "" {
				name = n
			}
			for _, r := range h.Result.Results {
				o := Observation{SearchID: s.ID, At: s.CreatedAt, ClientID: s.ClientID, ScheduleID: s.ScheduleID, Source: source, Kind: s.Kind,
					HotelID: h.HotelID, HotelName: name, Provider: r.Provider, CheckIn: ci, CheckOut: co, Nights: nights, Adults: req.Adults, Children: req.Children,
					Found: r.Found, Cached: r.Cached}
				if r.DurationMs != nil {
					o.DurationMs = *r.DurationMs
				}
				if s.Kind == "packages" {
					// paket: en ucuz oda/pansiyon
					var best *float64
					var bestList *float64
					var bestRoom, bestBoard string
					var bestDisc float64
					for _, rm := range r.Rooms {
						for _, b := range rm.Boards {
							if b.Price == nil || *b.Price <= 0 {
								continue
							}
							if best == nil || *b.Price < *best {
								best, bestList, bestDisc = b.Price, b.ListPrice, b.DiscountRate
								bestRoom = rm.RoomName
								if b.BoardType != nil {
									bestBoard = *b.BoardType
								}
							}
							o.Rooms = append(o.Rooms, types.RoomOffer{RoomName: rm.RoomName, BoardType: types.Deref(b.BoardType), Price: b.Price, ListPrice: b.ListPrice, DiscountRate: b.DiscountRate, Available: true, Status: types.RoomAvailable, Currency: types.Str("TL")})
						}
					}
					o.Available = best != nil
					o.Price, o.ListPrice, o.Discount, o.RoomName, o.BoardType = best, bestList, bestDisc, bestRoom, bestBoard
				} else if r.Price != nil {
					p := r.Price
					o.Available = p.Available
					o.Price = p.Price
					o.ListPrice = p.ListPrice
					o.Discount = p.DiscountRate
					o.RoomName = types.Deref(p.RoomName)
					o.BoardType = types.Deref(p.BoardType)
					o.Rooms = p.Rooms
				}
				out = append(out, o)
			}
			for _, e := range h.Result.Errors {
				out = append(out, Observation{SearchID: s.ID, At: s.CreatedAt, ClientID: s.ClientID, ScheduleID: s.ScheduleID, Source: source, Kind: s.Kind,
					HotelID: h.HotelID, HotelName: name, Provider: e.Provider, CheckIn: ci, CheckOut: co, Nights: nights, Adults: req.Adults, Children: req.Children, Err: e.Error})
			}
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].At.Before(out[j].At) })
	return out
}

// Filter gozlem filtresi (bos alan = filtre yok).
type Filter struct {
	HotelID    string
	HotelIDs   map[string]bool
	Providers  map[string]bool
	Source     string // "", scheduled, instant
	ScheduleID *int
	Kind       string // "", prices, packages
	Adults     int
	Nights     int
}

func (f Filter) match(o Observation) bool {
	if f.HotelID != "" && o.HotelID != f.HotelID {
		return false
	}
	if len(f.HotelIDs) > 0 && !f.HotelIDs[o.HotelID] {
		return false
	}
	if len(f.Providers) > 0 && !f.Providers[o.Provider] {
		return false
	}
	if f.Source != "" && f.Source != "all" && o.Source != f.Source {
		return false
	}
	if f.ScheduleID != nil && (o.ScheduleID == nil || *o.ScheduleID != *f.ScheduleID) {
		return false
	}
	if f.Kind != "" && o.Kind != f.Kind {
		return false
	}
	if f.Adults > 0 && o.Adults != f.Adults {
		return false
	}
	if f.Nights > 0 && o.Nights != f.Nights {
		return false
	}
	return true
}

func Apply(obs []Observation, f Filter) []Observation {
	out := make([]Observation, 0, len(obs))
	for _, o := range obs {
		if f.match(o) {
			out = append(out, o)
		}
	}
	return out
}

// metricValue secilen metrik: total | nightly | list | discount. Fiyatsiz gozlemde nil.
func metricValue(o Observation, metric string) *float64 {
	switch metric {
	case "nightly":
		if o.Price != nil && o.Nights > 0 {
			return types.F64(math.Round(*o.Price/float64(o.Nights)*100) / 100)
		}
		return nil
	case "list":
		return o.ListPrice
	case "discount":
		if o.Price == nil {
			return nil
		}
		return types.F64(o.Discount)
	default:
		return o.Price
	}
}

// Point seri noktasi.
type Point struct {
	T         string   `json:"t"` // ISO tarih-zaman (axis=searched) veya YYYY-MM-DD (axis=checkin)
	V         *float64 `json:"v"`
	SearchID  int64    `json:"searchId"`
	Available bool     `json:"available"`
	Price     *float64 `json:"price,omitempty"`
	ListPrice *float64 `json:"listPrice,omitempty"`
	Discount  float64  `json:"discountRate"`
	CheckIn   string   `json:"checkIn"`
	CheckOut  string   `json:"checkOut"`
	Nights    int      `json:"nights"`
	RoomName  string   `json:"roomName,omitempty"`
	BoardType string   `json:"boardType,omitempty"`
	Source    string   `json:"source"`
	Err       string   `json:"error,omitempty"`
}

type Series struct {
	Key    string   `json:"key"`
	Label  string   `json:"label"`
	Points []Point  `json:"points"`
	Last   *float64 `json:"last"`
	Min    *float64 `json:"min"`
	Max    *float64 `json:"max"`
	Avg    *float64 `json:"avg"`
	Count  int      `json:"count"`
}

func pointOf(o Observation, axis, metric string) Point {
	t := o.At.UTC().Format(time.RFC3339)
	if axis == "checkin" {
		t = o.CheckIn
	}
	return Point{T: t, V: metricValue(o, metric), SearchID: o.SearchID, Available: o.Available, Price: o.Price, ListPrice: o.ListPrice, Discount: o.Discount,
		CheckIn: o.CheckIn, CheckOut: o.CheckOut, Nights: o.Nights, RoomName: o.RoomName, BoardType: o.BoardType, Source: o.Source, Err: o.Err}
}

func finish(s *Series) {
	var sum float64
	n := 0
	for _, p := range s.Points {
		if p.V == nil {
			continue
		}
		n++
		sum += *p.V
		if s.Min == nil || *p.V < *s.Min {
			s.Min = types.F64(*p.V)
		}
		if s.Max == nil || *p.V > *s.Max {
			s.Max = types.F64(*p.V)
		}
		s.Last = types.F64(*p.V)
	}
	s.Count = n
	if n > 0 {
		s.Avg = types.F64(math.Round(sum/float64(n)*100) / 100)
	}
	sort.SliceStable(s.Points, func(i, j int) bool { return s.Points[i].T < s.Points[j].T })
}

// SeriesBy gozlemleri anahtara (site, otel, oda...) gore serilere boler.
func SeriesBy(obs []Observation, keyOf func(Observation) (string, string), axis, metric string, includeErrors bool) []Series {
	order := []string{}
	m := map[string]*Series{}
	for _, o := range obs {
		if o.Err != "" && !includeErrors {
			continue
		}
		k, label := keyOf(o)
		if k == "" {
			continue
		}
		s, ok := m[k]
		if !ok {
			s = &Series{Key: k, Label: label}
			m[k] = s
			order = append(order, k)
		}
		s.Points = append(s.Points, pointOf(o, axis, metric))
	}
	out := make([]Series, 0, len(order))
	for _, k := range order {
		finish(m[k])
		out = append(out, *m[k])
	}
	return out
}

// ProviderStat site bazli ozet.
type ProviderStat struct {
	Provider      string   `json:"provider"`
	Label         string   `json:"label"`
	Observations  int      `json:"observations"`
	Priced        int      `json:"priced"`
	Available     int      `json:"available"`
	AvailableRate float64  `json:"availableRate"` // 0-100 (fiyatli gozlemler icinde)
	Errors        int      `json:"errors"`
	CheapestCount int      `json:"cheapestCount"`
	CheapestRate  float64  `json:"cheapestRate"` // 0-100 (karsilastirilabilen aramalar icinde)
	AvgPrice      *float64 `json:"avgPrice"`
	MinPrice      *float64 `json:"minPrice"`
	MaxPrice      *float64 `json:"maxPrice"`
	LastPrice     *float64 `json:"lastPrice"`
	LastAt        string   `json:"lastAt,omitempty"`
	AvgDiscount   float64  `json:"avgDiscount"`
	AvgDurationMs int64    `json:"avgDurationMs"`
}

// ProviderStats site bazli ozet: musaitlik, hata, en ucuz sikligi (ayni arama+otel icindeki musait gozlemler arasinda).
func ProviderStats(obs []Observation, labels map[string]string) []ProviderStat {
	type grp struct {
		stat         ProviderStat
		sum, discSum float64
		durSum       int64
		durN         int
	}
	m := map[string]*grp{}
	order := []string{}
	get := func(p string) *grp {
		g, ok := m[p]
		if !ok {
			g = &grp{stat: ProviderStat{Provider: p, Label: labelOr(labels, p)}}
			m[p] = g
			order = append(order, p)
		}
		return g
	}
	// en ucuz: (searchId, hotelId) bazinda
	type key struct {
		s int64
		h string
	}
	cheapest := map[key]string{}
	cheapVal := map[key]float64{}
	for _, o := range obs {
		g := get(o.Provider)
		g.stat.Observations++
		if o.Err != "" {
			g.stat.Errors++
			continue
		}
		if o.DurationMs > 0 && !o.Cached {
			g.durSum += o.DurationMs
			g.durN++
		}
		if o.Price == nil {
			continue
		}
		g.stat.Priced++
		g.sum += *o.Price
		g.discSum += o.Discount
		if o.Available {
			g.stat.Available++
			k := key{o.SearchID, o.HotelID}
			if v, ok := cheapVal[k]; !ok || *o.Price < v {
				cheapVal[k] = *o.Price
				cheapest[k] = o.Provider
			}
		}
		if g.stat.MinPrice == nil || *o.Price < *g.stat.MinPrice {
			g.stat.MinPrice = types.F64(*o.Price)
		}
		if g.stat.MaxPrice == nil || *o.Price > *g.stat.MaxPrice {
			g.stat.MaxPrice = types.F64(*o.Price)
		}
		g.stat.LastPrice = types.F64(*o.Price)
		g.stat.LastAt = o.At.UTC().Format(time.RFC3339)
	}
	for _, p := range cheapest {
		get(p).stat.CheapestCount++
	}
	total := len(cheapest)
	out := make([]ProviderStat, 0, len(order))
	for _, p := range order {
		g := m[p]
		if g.stat.Priced > 0 {
			g.stat.AvgPrice = types.F64(math.Round(g.sum/float64(g.stat.Priced)*100) / 100)
			g.stat.AvgDiscount = math.Round(g.discSum / float64(g.stat.Priced))
			g.stat.AvailableRate = math.Round(float64(g.stat.Available)/float64(g.stat.Priced)*1000) / 10
		}
		if total > 0 {
			g.stat.CheapestRate = math.Round(float64(g.stat.CheapestCount)/float64(total)*1000) / 10
		}
		if g.durN > 0 {
			g.stat.AvgDurationMs = g.durSum / int64(g.durN)
		}
		out = append(out, g.stat)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CheapestCount > out[j].CheapestCount })
	return out
}

func labelOr(labels map[string]string, p string) string {
	if l, ok := labels[p]; ok && l != "" {
		return l
	}
	return p
}

// Compare bir otel icin son gozlem (site basina en gunceli) + site istatistikleri.
type CompareRow struct {
	Provider  string   `json:"provider"`
	Label     string   `json:"label"`
	At        string   `json:"at"`
	SearchID  int64    `json:"searchId"`
	Price     *float64 `json:"price"`
	ListPrice *float64 `json:"listPrice,omitempty"`
	Discount  float64  `json:"discountRate"`
	Available bool     `json:"available"`
	RoomName  string   `json:"roomName,omitempty"`
	BoardType string   `json:"boardType,omitempty"`
	CheckIn   string   `json:"checkIn"`
	CheckOut  string   `json:"checkOut"`
	Nights    int      `json:"nights"`
	Rooms     int      `json:"rooms"`
	Err       string   `json:"error,omitempty"`
}

// LatestPerProvider her site icin en guncel gozlem (hata gozlemleri yalnizca fiyatli gozlem yoksa).
func LatestPerProvider(obs []Observation, labels map[string]string) []CompareRow {
	m := map[string]Observation{}
	order := []string{}
	for _, o := range obs {
		cur, ok := m[o.Provider]
		if !ok {
			order = append(order, o.Provider)
			m[o.Provider] = o
			continue
		}
		if o.Err == "" && (cur.Err != "" || !o.At.Before(cur.At)) {
			m[o.Provider] = o
		}
	}
	out := make([]CompareRow, 0, len(order))
	for _, p := range order {
		o := m[p]
		out = append(out, CompareRow{Provider: p, Label: labelOr(labels, p), At: o.At.UTC().Format(time.RFC3339), SearchID: o.SearchID, Price: o.Price, ListPrice: o.ListPrice,
			Discount: o.Discount, Available: o.Available, RoomName: o.RoomName, BoardType: o.BoardType, CheckIn: o.CheckIn, CheckOut: o.CheckOut, Nights: o.Nights, Rooms: len(o.Rooms), Err: o.Err})
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if (a.Price == nil) != (b.Price == nil) {
			return a.Price != nil
		}
		if a.Price != nil && b.Price != nil && *a.Price != *b.Price {
			return *a.Price < *b.Price
		}
		return a.Provider < b.Provider
	})
	return out
}

// MinPerSearch her arama icin siteler arasindaki en ucuz musait gozlemi doner (otel bazinda "sitelerin en ucuzu" serisi).
func MinPerSearch(obs []Observation) []Observation {
	type key struct {
		s int64
		h string
	}
	best := map[key]Observation{}
	order := []key{}
	for _, o := range obs {
		if o.Err != "" || o.Price == nil || !o.Available {
			continue
		}
		k := key{o.SearchID, o.HotelID}
		cur, ok := best[k]
		if !ok {
			order = append(order, k)
			best[k] = o
			continue
		}
		if *o.Price < *cur.Price {
			best[k] = o
		}
	}
	out := make([]Observation, 0, len(order))
	for _, k := range order {
		out = append(out, best[k])
	}
	return out
}

// RoomSeries otel+site icin oda|pansiyon bazli seriler.
func RoomSeries(obs []Observation, axis string) []Series {
	order := []string{}
	m := map[string]*Series{}
	for _, o := range obs {
		if o.Err != "" {
			continue
		}
		for _, r := range o.Rooms {
			if r.Price == nil {
				continue
			}
			k := r.RoomName + " · " + r.BoardType
			s, ok := m[k]
			if !ok {
				s = &Series{Key: k, Label: strings.TrimSuffix(k, " · ")}
				m[k] = s
				order = append(order, k)
			}
			t := o.At.UTC().Format(time.RFC3339)
			if axis == "checkin" {
				t = o.CheckIn
			}
			s.Points = append(s.Points, Point{T: t, V: r.Price, SearchID: o.SearchID, Available: r.Available, Price: r.Price, ListPrice: r.ListPrice, Discount: r.DiscountRate,
				CheckIn: o.CheckIn, CheckOut: o.CheckOut, Nights: o.Nights, RoomName: r.RoomName, BoardType: r.BoardType, Source: o.Source})
		}
	}
	out := make([]Series, 0, len(order))
	for _, k := range order {
		finish(m[k])
		out = append(out, *m[k])
	}
	// en ucuzdan pahaliya
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Avg == nil || out[j].Avg == nil {
			return out[i].Avg != nil
		}
		return *out[i].Avg < *out[j].Avg
	})
	return out
}

// Summary donem KPI'lari.
type Summary struct {
	Observations  int      `json:"observations"`
	Searches      int      `json:"searches"`
	Hotels        int      `json:"hotels"`
	Providers     int      `json:"providers"`
	AvgDiscount   float64  `json:"avgDiscount"`
	AvailableRate float64  `json:"availableRate"`
	Cheapest      string   `json:"cheapestProvider"`
	CheapestLabel string   `json:"cheapestLabel"`
	CheapestRate  float64  `json:"cheapestRate"`
	FirstAt       string   `json:"firstAt,omitempty"`
	LastAt        string   `json:"lastAt,omitempty"`
	Scheduled     int      `json:"scheduledSearches"`
	Instant       int      `json:"instantSearches"`
	TrendPct      *float64 `json:"trendPct"` // sitelerin en ucuzu: ilk hafta ort -> son hafta ort
	TopMovers     []Mover  `json:"topMovers"`
}

type Mover struct {
	HotelID   string  `json:"hotelId"`
	HotelName string  `json:"hotelName"`
	First     float64 `json:"first"`
	Last      float64 `json:"last"`
	ChangePct float64 `json:"changePct"`
}

func Summarize(obs []Observation, labels map[string]string) Summary {
	s := Summary{}
	searches := map[int64]string{}
	hotels := map[string]bool{}
	provs := map[string]bool{}
	var disc float64
	priced, avail := 0, 0
	for _, o := range obs {
		s.Observations++
		searches[o.SearchID] = o.Source
		hotels[o.HotelID] = true
		provs[o.Provider] = true
		if o.Price != nil {
			priced++
			disc += o.Discount
			if o.Available {
				avail++
			}
		}
		if s.FirstAt == "" || o.At.UTC().Format(time.RFC3339) < s.FirstAt {
			s.FirstAt = o.At.UTC().Format(time.RFC3339)
		}
		if o.At.UTC().Format(time.RFC3339) > s.LastAt {
			s.LastAt = o.At.UTC().Format(time.RFC3339)
		}
	}
	s.Searches, s.Hotels, s.Providers = len(searches), len(hotels), len(provs)
	for _, src := range searches {
		if src == "scheduled" {
			s.Scheduled++
		} else {
			s.Instant++
		}
	}
	if priced > 0 {
		s.AvgDiscount = math.Round(disc / float64(priced))
		s.AvailableRate = math.Round(float64(avail)/float64(priced)*1000) / 10
	}
	ps := ProviderStats(obs, labels)
	if len(ps) > 0 && ps[0].CheapestCount > 0 {
		s.Cheapest, s.CheapestLabel, s.CheapestRate = ps[0].Provider, ps[0].Label, ps[0].CheapestRate
	}
	// trend ve hareket: otel bazinda sitelerin en ucuzu, ilk ve son gozlem
	mins := MinPerSearch(obs)
	byHotel := map[string][]Observation{}
	for _, o := range mins {
		byHotel[o.HotelID] = append(byHotel[o.HotelID], o)
	}
	var sumFirst, sumLast float64
	for hid, list := range byHotel {
		sort.SliceStable(list, func(i, j int) bool { return list[i].At.Before(list[j].At) })
		f, l := *list[0].Price, *list[len(list)-1].Price
		sumFirst += f
		sumLast += l
		if len(list) >= 2 && f > 0 {
			s.TopMovers = append(s.TopMovers, Mover{HotelID: hid, HotelName: list[0].HotelName, First: f, Last: l, ChangePct: math.Round((l-f)/f*1000) / 10})
		}
	}
	if sumFirst > 0 && len(byHotel) > 0 {
		s.TrendPct = types.F64(math.Round((sumLast-sumFirst)/sumFirst*1000) / 10)
	}
	sort.SliceStable(s.TopMovers, func(i, j int) bool { return math.Abs(s.TopMovers[i].ChangePct) > math.Abs(s.TopMovers[j].ChangePct) })
	if len(s.TopMovers) > 6 {
		s.TopMovers = s.TopMovers[:6]
	}
	return s
}
