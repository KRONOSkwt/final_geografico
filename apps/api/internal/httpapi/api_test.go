package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"ojo-del-valle/api/internal/generation"
	"ojo-del-valle/api/internal/geodesy"
	"ojo-del-valle/api/internal/grid"
	"ojo-del-valle/api/internal/store"
	"ojo-del-valle/api/internal/vsh1"
)

type fakeStore struct {
	datasetID     string
	pingErr       error
	categories    []store.Category
	places        []store.Place
	scenarios     []store.Scenario
	buildings     map[int]store.Building
	createdPlace  *store.PlaceCreate
	updatedPlace  *store.PlaceUpdate
	deletedScenID string
	nextPlaceID   int
}

func (f *fakeStore) Ping(context.Context) error { return f.pingErr }
func (f *fakeStore) DatasetID(context.Context) (string, error) {
	return f.datasetID, nil
}
func (f *fakeStore) Categories(context.Context) ([]store.Category, error) { return f.categories, nil }
func (f *fakeStore) Places(context.Context, string, string) ([]store.Place, error) {
	return f.places, nil
}
func (f *fakeStore) Place(_ context.Context, id int) (store.Place, bool, error) {
	for _, p := range f.places {
		if p.ID == id {
			return p, true, nil
		}
	}
	return store.Place{}, false, nil
}
func (f *fakeStore) CreatePlace(_ context.Context, in store.PlaceCreate) (store.Place, error) {
	f.createdPlace = &in
	f.nextPlaceID++
	place := store.Place{
		ID: f.nextPlaceID, Name: in.Name, CategoryID: in.CategoryID, Description: in.Description,
		UsefulData: in.UsefulData, Lon: in.Position.Lon, Lat: in.Position.Lat, UTMX: in.Position.UTMX,
		UTMY: in.Position.UTMY, ElevMsnm: in.Position.ElevMsnm, UpdatedAt: time.Now(),
	}
	f.places = append(f.places, place)
	return place, nil
}
func (f *fakeStore) UpdatePlace(_ context.Context, id int, in store.PlaceUpdate) (store.Place, bool, error) {
	f.updatedPlace = &in
	for i := range f.places {
		if f.places[i].ID != id {
			continue
		}
		f.places[i].Name = in.Name
		if in.Position != nil {
			f.places[i].Lon = in.Position.Lon
			f.places[i].Lat = in.Position.Lat
			f.places[i].UTMX = in.Position.UTMX
			f.places[i].UTMY = in.Position.UTMY
			f.places[i].ElevMsnm = in.Position.ElevMsnm
		}
		return f.places[i], true, nil
	}
	return store.Place{}, false, nil
}
func (f *fakeStore) DeletePlace(_ context.Context, id int) (bool, error) {
	for i := range f.places {
		if f.places[i].ID == id {
			f.places = append(f.places[:i], f.places[i+1:]...)
			return true, nil
		}
	}
	return false, nil
}
func (f *fakeStore) Scenarios(context.Context) ([]store.Scenario, error) { return f.scenarios, nil }
func (f *fakeStore) CreateScenario(_ context.Context, in store.ScenarioCreate) (store.Scenario, error) {
	towers := append([]store.ScenarioTower{}, in.Towers...)
	for i := range towers {
		towers[i].ID = "tower-uuid"
	}
	scenario := store.Scenario{
		ID: "11111111-2222-4333-8444-555555555555", Name: in.Name, EarthCurvature: in.EarthCurvature,
		MetricsSummary: in.MetricsSummary, CreatedAt: time.Now(), Towers: towers,
	}
	f.scenarios = append(f.scenarios, scenario)
	return scenario, nil
}
func (f *fakeStore) DeleteScenario(_ context.Context, id string) (bool, error) {
	f.deletedScenID = id
	for i := range f.scenarios {
		if f.scenarios[i].ID == id {
			f.scenarios = append(f.scenarios[:i], f.scenarios[i+1:]...)
			return true, nil
		}
	}
	return false, nil
}
func (f *fakeStore) Building(_ context.Context, id int) (store.Building, bool, error) {
	building, ok := f.buildings[id]
	return building, ok, nil
}

func testGeneration(t *testing.T) *generation.Generation {
	t.Helper()
	cfg := map[string]any{
		"grid_rows": 960.0, "grid_cols": 960.0, "pixel_size_m": 12.5,
		"utm_min_x": 320384.8353024756 - 6000, "utm_max_y": 7617764.314423008 + 6000,
		"origin_utm_x": 320384.8353024756, "origin_utm_y": 7617764.314423008,
		"z_base_msnm": 1750.0,
		"bounds_wgs84": []any{-64.782, -21.588, -64.666, -21.48},
	}
	g, err := grid.FromSpatialConfig(cfg)
	if err != nil {
		t.Fatalf("grid: %v", err)
	}
	dem := make([]float32, g.CellCount())
	dsm := make([]float32, g.CellCount())
	for i := range dem {
		dem[i], dsm[i] = 1900, 1900
	}
	dsm[g.Index(480, 480)] = 1930
	return &generation.Generation{
		Grid: g, SpatialConfig: cfg, DEM: dem, DSM: dsm,
		Index: generation.Index{
			Buildings: []generation.BuildingCells{{ID: 1, Cells: []uint32{210}}},
			PopGroups: []generation.PopGroup{{PerCell: 3, Cells: []uint32{210, 211}}},
		},
		DatasetID: "ds-1", Tier: "demo", AnalyticalReady: false,
	}
}

func newAPI(t *testing.T) (*API, *fakeStore) {
	t.Helper()
	fake := &fakeStore{
		datasetID:  "ds-1",
		categories: []store.Category{{ID: 1, Slug: "salud", Name: "Salud", ColorHex: "#fff", IconName: "hospital", PlaceCount: 1}},
		places:      []store.Place{{ID: 1, Name: "P", CategoryID: 1, Lon: -64.7343, Lat: -21.5339, ElevMsnm: 1900}},
		buildings:   map[int]store.Building{1: {ID: 1, HeightM: 12}},
		nextPlaceID: 1,
	}
	api := &API{Gen: testGeneration(t), Store: fake, AssetsDir: t.TempDir()}
	api.IdentityOK.Store(true)
	return api, fake
}

func do(t *testing.T, api *API, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(raw)
	}
	recorder := httptest.NewRecorder()
	NewRouter(api, "http://localhost:5173").ServeHTTP(recorder, httptest.NewRequest(method, path, reader))
	return recorder
}

func centerLonLat(t *testing.T, gen *generation.Generation) (float64, float64) {
	t.Helper()
	x, y := gen.Grid.CellCenter(480, 480)
	return geodesy.Inverse(x, y)
}

func TestHealthAndReady(t *testing.T) {
	api, _ := newAPI(t)
	if rec := do(t, api, http.MethodGet, "/api/health", nil); rec.Code != http.StatusOK {
		t.Fatalf("health = %d", rec.Code)
	}
	rec := do(t, api, http.MethodGet, "/api/ready", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("ready = %d: %s", rec.Code, rec.Body)
	}
	var ready map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &ready)
	if ready["dataset_id"] != "ds-1" || ready["tier"] != "demo" || ready["analytical_ready"] != false {
		t.Fatalf("ready body = %v", ready)
	}

	api.Gen = nil
	rec = do(t, api, http.MethodGet, "/api/ready", nil)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("ready without generation = %d", rec.Code)
	}
	var failure map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &failure)
	want := map[string]any{"error": map[string]any{"code": "dataset_unavailable", "message": "No analytical dataset is available."}}
	wantJSON, _ := json.Marshal(want)
	gotJSON, _ := json.Marshal(failure)
	if string(gotJSON) != string(wantJSON) {
		t.Fatalf("ready error = %s, want %s", gotJSON, wantJSON)
	}

	api.Gen = testGeneration(t)
	api.Store.(*fakeStore).datasetID = "other"
	if rec := do(t, api, http.MethodGet, "/api/ready", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("identity mismatch must be 503, got %d", rec.Code)
	}
	if api.IdentityOK.Load() {
		t.Fatal("identity must be cleared on mismatch")
	}
}

func TestBootstrapShape(t *testing.T) {
	api, _ := newAPI(t)
	rec := do(t, api, http.MethodGet, "/api/bootstrap", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("bootstrap = %d: %s", rec.Code, rec.Body)
	}
	var body map[string]json.RawMessage
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	for _, key := range []string{"dataset_id", "spatial_config", "scenarios"} {
		if _, ok := body[key]; !ok {
			t.Fatalf("bootstrap missing %q", key)
		}
	}
	for _, forbidden := range []string{"pois", "places", "categories"} {
		if _, ok := body[forbidden]; ok {
			t.Fatalf("bootstrap must not include %q", forbidden)
		}
	}
}

func TestAssets(t *testing.T) {
	api, _ := newAPI(t)
	if err := os.WriteFile(filepath.Join(api.AssetsDir, "dem.bin"), []byte("dem-bytes"), 0o644); err != nil {
		t.Fatal(err)
	}
	rec := do(t, api, http.MethodGet, "/api/assets/dem.bin", nil)
	if rec.Code != http.StatusOK || rec.Body.String() != "dem-bytes" {
		t.Fatalf("asset = %d %q", rec.Code, rec.Body)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/octet-stream" {
		t.Fatalf("content type = %q", got)
	}
	if rec := do(t, api, http.MethodGet, "/api/assets/../go.mod", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("unknown asset must be 404, got %d", rec.Code)
	}
	api.Gen = nil
	if rec := do(t, api, http.MethodGet, "/api/assets/dem.bin", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("asset without generation must be 503, got %d", rec.Code)
	}
}

func towerBody(active bool, radius float64) map[string]any {
	return map[string]any{
		"earth_curvature": true,
		"towers": []map[string]any{{
			"id": "tower-1", "name": "T1", "utm_x": 320384.8353024756, "utm_y": 7617764.314423008,
			"height_mast_m": 30.0, "radius_max_m": radius, "height_rx_m": 2.0, "active": active,
		}},
	}
}

func TestViewshedComputeVSH1(t *testing.T) {
	api, _ := newAPI(t)
	rec := do(t, api, http.MethodPost, "/api/viewshed/compute", towerBody(true, 50))
	if rec.Code != http.StatusOK {
		t.Fatalf("viewshed = %d: %s", rec.Code, rec.Body)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/octet-stream" {
		t.Fatalf("content type = %q", got)
	}
	metricsJSON, mask, err := vsh1.Unpack(rec.Body.Bytes())
	if err != nil {
		t.Fatalf("VSH1: %v", err)
	}
	if len(mask) != 921600 {
		t.Fatalf("mask = %d bytes", len(mask))
	}
	var payload map[string]any
	if err := json.Unmarshal(metricsJSON, &payload); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{
		"area_covered_km2", "blind_area_km2", "coverage_pct", "redundancy_counts",
		"buildings_covered", "buildings_total", "buildings_pct",
		"population_covered", "population_total", "population_pct", "timing_ms",
	} {
		if _, ok := payload[key]; !ok {
			t.Fatalf("metrics missing %q", key)
		}
	}
	if mask[api.Gen.Grid.Index(480, 480)] != 1 {
		t.Fatal("origin must be covered")
	}
	covered := 0
	for _, v := range mask {
		covered += int(v)
	}
	if covered <= 1 {
		t.Fatalf("expected visible cells, got %d", covered)
	}

	zero := do(t, api, http.MethodPost, "/api/viewshed/compute", towerBody(false, 50))
	if zero.Code != http.StatusOK {
		t.Fatalf("zero towers = %d", zero.Code)
	}
	_, zeroMask, err := vsh1.Unpack(zero.Body.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	for i, v := range zeroMask {
		if v != 0 {
			t.Fatalf("zero towers must produce an all-zero mask at %d", i)
		}
	}
}

// Golden VSH1 response: fixed scenario, mask hash and metrics pinned from the real packer.
func TestVSH1GoldenResponse(t *testing.T) {
	api, _ := newAPI(t)
	rec := do(t, api, http.MethodPost, "/api/viewshed/compute", towerBody(true, 50))
	if rec.Code != http.StatusOK {
		t.Fatalf("viewshed = %d: %s", rec.Code, rec.Body)
	}
	metricsJSON, mask, err := vsh1.Unpack(rec.Body.Bytes())
	if err != nil {
		t.Fatalf("VSH1: %v", err)
	}
	var payload map[string]any
	if err := json.Unmarshal(metricsJSON, &payload); err != nil {
		t.Fatal(err)
	}
	delete(payload, "timing_ms") // wall-clock timing is not reproducible
	normalized, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	const goldenMetrics = `{"area_covered_km2":0.00765625,"blind_area_km2":143.99234375,"buildings_covered":0,"buildings_pct":0,"buildings_total":1,"coverage_pct":0.005316840277777777,"population_covered":0,"population_pct":0,"population_total":6,"redundancy_counts":{"level_0":921551,"level_1":49,"level_2":0,"level_3_plus":0}}`
	if string(normalized) != goldenMetrics {
		t.Fatalf("golden metrics changed:\n got %s\nwant %s", normalized, goldenMetrics)
	}
	sum := sha256.Sum256(mask)
	const goldenMaskSHA256 = `cdbb2bb84032b92cd2aae8e29a5198725dfb436bbc9b438ffd703953e15ea11d`
	if got := hex.EncodeToString(sum[:]); got != goldenMaskSHA256 {
		t.Fatalf("golden mask hash changed: got %s want %s", got, goldenMaskSHA256)
	}
}

// Bounded concurrent load: parallel requests must all succeed with identical masks.
func TestConcurrentViewshedRequests(t *testing.T) {
	api, _ := newAPI(t)
	const requests = 8
	bodies := make([][]byte, requests)
	codes := make([]int, requests)
	var wg sync.WaitGroup
	for i := 0; i < requests; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			recorder := httptest.NewRecorder()
			raw, _ := json.Marshal(towerBody(true, 25))
			NewRouter(api, "http://localhost:5173").ServeHTTP(
				recorder, httptest.NewRequest(http.MethodPost, "/api/viewshed/compute", bytes.NewReader(raw)))
			codes[i] = recorder.Code
			bodies[i] = recorder.Body.Bytes()
		}(i)
	}
	wg.Wait()

	_, reference, err := vsh1.Unpack(bodies[0])
	if err != nil {
		t.Fatalf("VSH1: %v", err)
	}
	for i := 0; i < requests; i++ {
		if codes[i] != http.StatusOK {
			t.Fatalf("request %d = %d", i, codes[i])
		}
		_, mask, err := vsh1.Unpack(bodies[i])
		if err != nil {
			t.Fatalf("request %d: %v", i, err)
		}
		for j := range reference {
			if mask[j] != reference[j] {
				t.Fatalf("request %d mask differs at %d", i, j)
			}
		}
	}
}

func TestViewshedRejectsInvalidInput(t *testing.T) {
	api, _ := newAPI(t)
	six := map[string]any{"earth_curvature": false, "towers": make([]map[string]any, 6)}
	for i := range six["towers"].([]map[string]any) {
		six["towers"].([]map[string]any)[i] = map[string]any{
			"utm_x": 320384.8353024756, "utm_y": 7617764.314423008,
			"height_mast_m": 30.0, "radius_max_m": 50.0, "height_rx_m": 2.0, "active": true,
		}
	}
	if rec := do(t, api, http.MethodPost, "/api/viewshed/compute", six); rec.Code != http.StatusBadRequest {
		t.Fatalf("six towers must be 400, got %d", rec.Code)
	}
	outside := towerBody(true, 50)
	outside["towers"].([]map[string]any)[0]["utm_x"] = 1.0
	if rec := do(t, api, http.MethodPost, "/api/viewshed/compute", outside); rec.Code != http.StatusBadRequest {
		t.Fatalf("outside tower must be 400, got %d", rec.Code)
	}
}

func TestProfile(t *testing.T) {
	api, _ := newAPI(t)
	body := map[string]any{
		"from": map[string]any{"utm_x": 320384.8353024756, "utm_y": 7617764.314423008},
		"to":   map[string]any{"utm_x": 320434.8353024756, "utm_y": 7617764.314423008},
		"height_tx_m": 10.0, "height_rx_m": 2.0, "radius_max_m": 500.0,
		"earth_curvature": true, "samples": 5,
	}
	rec := do(t, api, http.MethodPost, "/api/profile", body)
	if rec.Code != http.StatusOK {
		t.Fatalf("profile = %d: %s", rec.Code, rec.Body)
	}
	var result map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &result)
	if result["distance_m"] != 50.0 || result["within_radius"] != true {
		t.Fatalf("profile = %v", result)
	}
	if samples, ok := result["samples"].([]any); !ok || len(samples) != 5 {
		t.Fatalf("samples = %v", result["samples"])
	}
	body["from"] = map[string]any{"utm_x": 1.0, "utm_y": 1.0}
	if rec := do(t, api, http.MethodPost, "/api/profile", body); rec.Code != http.StatusBadRequest {
		t.Fatalf("outside endpoint must be 400, got %d", rec.Code)
	}
}

func TestBuildingsInspection(t *testing.T) {
	api, _ := newAPI(t)
	rec := do(t, api, http.MethodGet, "/api/buildings/1", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("building = %d: %s", rec.Code, rec.Body)
	}
	var body struct {
		ID          int      `json:"id"`
		CellIndices []uint32 `json:"cell_indices"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	if body.ID != 1 || len(body.CellIndices) != 1 || body.CellIndices[0] != 210 {
		t.Fatalf("building = %+v", body)
	}
	if rec := do(t, api, http.MethodGet, "/api/buildings/999", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("unknown building must be 404, got %d", rec.Code)
	}
}

func TestPlacesContracts(t *testing.T) {
	api, fake := newAPI(t)
	lon, lat := centerLonLat(t, api.Gen)

	if rec := do(t, api, http.MethodGet, "/api/categories", nil); rec.Code != http.StatusOK {
		t.Fatalf("categories = %d", rec.Code)
	}

	create := map[string]any{
		"name": "Nuevo", "category_id": 1, "description": "d", "useful_data": "u", "lon": lon, "lat": lat,
	}
	if rec := do(t, api, http.MethodPost, "/api/places", create); rec.Code != http.StatusCreated {
		t.Fatalf("create place = %d: %s", rec.Code, rec.Body)
	}
	if fake.createdPlace == nil || fake.createdPlace.Position.ElevMsnm != 1900 {
		t.Fatalf("create must interpolate the flat DEM: %+v", fake.createdPlace)
	}

	create["lon"], create["lat"] = 0.0, 0.0
	if rec := do(t, api, http.MethodPost, "/api/places", create); rec.Code != http.StatusBadRequest {
		t.Fatalf("out-of-bbox create must be 400, got %d", rec.Code)
	}

	ficha := map[string]any{"name": "Edit", "category_id": 1, "description": "d2", "useful_data": "u2"}
	if rec := do(t, api, http.MethodPut, "/api/places/1", ficha); rec.Code != http.StatusOK {
		t.Fatalf("update ficha = %d: %s", rec.Code, rec.Body)
	}
	if fake.updatedPlace == nil || fake.updatedPlace.Position != nil {
		t.Fatalf("a ficha-only update must keep geometry: %+v", fake.updatedPlace)
	}

	ficha["lon"] = lon + 0.0001
	if rec := do(t, api, http.MethodPut, "/api/places/1", ficha); rec.Code != http.StatusOK {
		t.Fatalf("update with lon = %d: %s", rec.Code, rec.Body)
	}
	if fake.updatedPlace.Position == nil || fake.updatedPlace.Position.Lat != -21.5339 {
		t.Fatalf("a single coordinate must combine with the persisted one: %+v", fake.updatedPlace.Position)
	}

	if rec := do(t, api, http.MethodDelete, "/api/places/1", nil); rec.Code != http.StatusNoContent {
		t.Fatalf("delete place = %d", rec.Code)
	}
	if rec := do(t, api, http.MethodDelete, "/api/places/1", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("second delete must be 404, got %d", rec.Code)
	}
}

func TestScenarios(t *testing.T) {
	api, fake := newAPI(t)
	body := map[string]any{
		"name": "Escenario 1", "description": "demo", "earth_curvature": true,
		"towers": []map[string]any{{
			"id": "t", "name": "Torre", "utm_x": 320384.8353024756, "utm_y": 7617764.314423008,
			"height_mast_m": 30.0, "radius_max_m": 50.0, "height_rx_m": 2.0, "active": true,
		}},
	}
	rec := do(t, api, http.MethodPost, "/api/scenarios", body)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create scenario = %d: %s", rec.Code, rec.Body)
	}
	var created struct {
		Scenario store.Scenario `json:"scenario"`
		Metrics  map[string]any `json:"metrics"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	if created.Scenario.Name != "Escenario 1" || len(created.Scenario.Towers) != 1 {
		t.Fatalf("scenario = %+v", created.Scenario)
	}
	if _, ok := created.Metrics["area_covered_km2"]; !ok {
		t.Fatalf("scenario metrics missing: %v", created.Metrics)
	}
	if len(fake.scenarios) != 1 {
		t.Fatalf("scenario not persisted: %d", len(fake.scenarios))
	}

	if rec := do(t, api, http.MethodGet, "/api/scenarios", nil); rec.Code != http.StatusOK {
		t.Fatalf("list scenarios = %d", rec.Code)
	}
	if rec := do(t, api, http.MethodDelete, "/api/scenarios/not-a-uuid", nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("invalid uuid = %d", rec.Code)
	}
	if rec := do(t, api, http.MethodDelete, "/api/scenarios/11111111-2222-4333-8444-555555555555", nil); rec.Code != http.StatusNoContent {
		t.Fatalf("delete scenario = %d", rec.Code)
	}
	if fake.deletedScenID != "11111111-2222-4333-8444-555555555555" {
		t.Fatalf("deleted id = %q", fake.deletedScenID)
	}
	if rec := do(t, api, http.MethodDelete, "/api/scenarios/11111111-2222-4333-8444-555555555555", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("second delete = %d", rec.Code)
	}
}

func TestSPAServing(t *testing.T) {
	api, _ := newAPI(t)
	api.WebDir = t.TempDir()
	if err := os.WriteFile(filepath.Join(api.WebDir, "index.html"), []byte("<html>spa</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(api.WebDir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(api.WebDir, "assets", "app.js"), []byte("console.log(1)"), 0o644); err != nil {
		t.Fatal(err)
	}

	if rec := do(t, api, http.MethodGet, "/", nil); rec.Code != http.StatusOK || rec.Body.String() != "<html>spa</html>" {
		t.Fatalf("root = %d %q", rec.Code, rec.Body)
	}
	if rec := do(t, api, http.MethodGet, "/assets/app.js", nil); rec.Code != http.StatusOK || rec.Body.String() != "console.log(1)" {
		t.Fatalf("asset = %d %q", rec.Code, rec.Body)
	}
	// Deep client route falls back to index.html.
	if rec := do(t, api, http.MethodGet, "/some/client/route", nil); rec.Code != http.StatusOK || rec.Body.String() != "<html>spa</html>" {
		t.Fatalf("fallback = %d %q", rec.Code, rec.Body)
	}
	// Unknown API route stays a JSON 404.
	rec := do(t, api, http.MethodGet, "/api/unknown", nil)
	if rec.Code != http.StatusNotFound || !bytes.Contains(rec.Body.Bytes(), []byte(`"code":"not_found"`)) {
		t.Fatalf("api 404 = %d %q", rec.Code, rec.Body)
	}
	// No bundle configured.
	api.WebDir = ""
	if rec := do(t, api, http.MethodGet, "/", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("unbundled = %d", rec.Code)
	}
}

func TestStoreFailureIs503(t *testing.T) {
	api, _ := newAPI(t)
	api.Store = &failingStore{}
	if rec := do(t, api, http.MethodGet, "/api/categories", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("store failure = %d", rec.Code)
	}
}

type failingStore struct{ fakeStore }

var errUnavailable = errors.New("unavailable")

func (f *failingStore) Categories(context.Context) ([]store.Category, error) {
	return nil, errUnavailable
}
