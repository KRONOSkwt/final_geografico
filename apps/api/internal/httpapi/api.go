// Package httpapi serves the Phase 2 API contracts from docs/02 section 7.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"

	"ojo-del-valle/api/internal/generation"
	"ojo-del-valle/api/internal/geodesy"
	"ojo-del-valle/api/internal/metrics"
	"ojo-del-valle/api/internal/store"
	"ojo-del-valle/api/internal/viewshed"
	"ojo-del-valle/api/internal/vsh1"
)

// API holds the process-wide dependencies of the HTTP layer.
type API struct {
	Gen       *generation.Generation
	Store     store.Store
	AssetsDir string
	// WebDir is the built SPA directory served on the same origin (empty disables it).
	WebDir string
	// IdentityOK reports whether the loaded generation matches the PostGIS dataset_state.
	IdentityOK atomic.Bool
}

// NewRouter builds the chi router with every Phase 2 route.
func NewRouter(api *API, origin string) http.Handler {
	router := chi.NewRouter()
	router.Use(cors.Handler(cors.Options{
		AllowedOrigins: []string{origin},
		AllowedMethods: []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete},
	}))

	router.Get("/api/health", api.handleHealth)
	router.Get("/api/ready", api.handleReady)
	router.Get("/api/bootstrap", api.handleBootstrap)
	router.Get("/api/assets/{name}", api.handleAsset)
	router.Post("/api/viewshed/compute", api.handleViewshedCompute)
	router.Post("/api/profile", api.handleProfile)
	router.Get("/api/buildings/{id}", api.handleBuilding)
	router.Get("/api/scenarios", api.handleScenariosList)
	router.Post("/api/scenarios", api.handleScenarioCreate)
	router.Delete("/api/scenarios/{id}", api.handleScenarioDelete)
	router.Get("/api/categories", api.handleCategories)
	router.Get("/api/places", api.handlePlacesList)
	router.Post("/api/places", api.handlePlaceCreate)
	router.Put("/api/places/{id}", api.handlePlaceUpdate)
	router.Delete("/api/places/{id}", api.handlePlaceDelete)

	// Everything else is the web client (SPA fallback) or a JSON 404 under /api.
	router.NotFound(api.handleSPA)
	return router
}

// ErrorResponse is the shared JSON error envelope.
type ErrorResponse struct {
	Error ErrorBody `json:"error"`
}

// ErrorBody carries the machine-readable code and human message.
type ErrorBody struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, ErrorResponse{Error: ErrorBody{Code: code, Message: message}})
}

func (a *API) analysisAvailable() bool {
	return a.Gen != nil && a.IdentityOK.Load()
}

func (a *API) requireAnalysis(w http.ResponseWriter) bool {
	if !a.analysisAvailable() {
		writeError(w, http.StatusServiceUnavailable, "dataset_unavailable",
			"No validated analytical dataset is available.")
		return false
	}
	return true
}

type healthResponse struct {
	Status      string `json:"status"`
	DBConnected bool   `json:"db_connected"`
	DSMLoaded   bool   `json:"dsm_loaded"`
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	connected := a.Store != nil && a.Store.Ping(ctx) == nil
	status := "ok"
	if !connected {
		status = "degraded"
	}
	writeJSON(w, http.StatusOK, healthResponse{
		Status:      status,
		DBConnected: connected,
		DSMLoaded:   a.Gen != nil,
	})
}

type readyResponse struct {
	DatasetID       string `json:"dataset_id"`
	Tier            string `json:"tier"`
	AnalyticalReady bool   `json:"analytical_ready"`
}

func (a *API) handleReady(w http.ResponseWriter, r *http.Request) {
	if a.Gen == nil {
		a.IdentityOK.Store(false)
		writeError(w, http.StatusServiceUnavailable, "dataset_unavailable", "No analytical dataset is available.")
		return
	}
	dbID, err := a.Store.DatasetID(r.Context())
	if err != nil || dbID != a.Gen.DatasetID {
		a.IdentityOK.Store(false)
		writeError(w, http.StatusServiceUnavailable, "dataset_unavailable",
			"The published generation does not match the PostGIS dataset identity.")
		return
	}
	a.IdentityOK.Store(true)
	if a.Gen.Tier == "analytical" && !a.Gen.AnalyticalReady {
		writeError(w, http.StatusServiceUnavailable, "dataset_unavailable",
			"The analytical generation is not qualified.")
		return
	}
	writeJSON(w, http.StatusOK, readyResponse{
		DatasetID:       a.Gen.DatasetID,
		Tier:            a.Gen.Tier,
		AnalyticalReady: a.Gen.AnalyticalReady,
	})
}

type bootstrapResponse struct {
	DatasetID     string           `json:"dataset_id"`
	SpatialConfig map[string]any   `json:"spatial_config"`
	Scenarios     []store.Scenario `json:"scenarios"`
}

func (a *API) handleBootstrap(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	scenarios, err := a.Store.Scenarios(r.Context())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Scenarios are unavailable.")
		return
	}
	writeJSON(w, http.StatusOK, bootstrapResponse{
		DatasetID:     a.Gen.DatasetID,
		SpatialConfig: a.Gen.SpatialConfig,
		Scenarios:     scenarios,
	})
}

var publicAssets = map[string]string{
	"dataset_manifest.json":       "application/json",
	"spatial_config.json":         "application/json",
	"dem.bin":                     "application/octet-stream",
	"dsm.bin":                     "application/octet-stream",
	"buildings_mesh.bin":          "application/octet-stream",
	"building_triangle_ids.bin":   "application/octet-stream",
	"basemap.webp":                "image/webp",
	"basemap_utm.webp":            "image/webp",
	"roads.geojson":               "application/geo+json",
	"hydrography.geojson":         "application/geo+json",
	"population_grid.geojson":     "application/geo+json",
}

func (a *API) handleAsset(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	name := chi.URLParam(r, "name")
	contentType, ok := publicAssets[name]
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "Unknown asset.")
		return
	}
	raw, err := os.ReadFile(filepath.Join(a.AssetsDir, name))
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "dataset_unavailable", "Asset is not available.")
		return
	}
	w.Header().Set("Content-Type", contentType)
	_, _ = w.Write(raw)
}

type towerInput struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	UTMX        float64 `json:"utm_x"`
	UTMY        float64 `json:"utm_y"`
	HeightMastM float64 `json:"height_mast_m"`
	RadiusMaxM  float64 `json:"radius_max_m"`
	HeightRxM   float64 `json:"height_rx_m"`
	Active      bool    `json:"active"`
}

func (in towerInput) toTower() viewshed.Tower {
	return viewshed.Tower{
		ID: in.ID, Name: in.Name, UTMX: in.UTMX, UTMY: in.UTMY,
		HeightMastM: in.HeightMastM, RadiusMaxM: in.RadiusMaxM,
		HeightRxM: in.HeightRxM, Active: in.Active,
	}
}

// resolveTowers validates up to five towers (including inactive ones).
func (a *API) resolveTowers(w http.ResponseWriter, inputs []towerInput) ([]viewshed.Tower, []int, []int, bool) {
	if len(inputs) > 5 {
		writeError(w, http.StatusBadRequest, "invalid_request", "At most five towers are allowed.")
		return nil, nil, nil, false
	}
	towers := make([]viewshed.Tower, len(inputs))
	rows := make([]int, len(inputs))
	cols := make([]int, len(inputs))
	for i, in := range inputs {
		tower := in.toTower()
		row, col, err := tower.Cell(a.Gen.Grid)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
			return nil, nil, nil, false
		}
		towers[i], rows[i], cols[i] = tower, row, col
	}
	return towers, rows, cols, true
}

func (a *API) decodeJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Invalid JSON body: "+err.Error())
		return false
	}
	return true
}

// computeMask evaluates every active tower and reduces the masks to 0..5.
func (a *API) computeMask(ctx context.Context, towers []viewshed.Tower, rows, cols []int, curvature bool) ([]uint8, time.Duration) {
	start := time.Now()
	gen := a.Gen
	masks := make([][]uint8, 0, len(towers))
	var mu sync.Mutex
	var wg sync.WaitGroup
	for i, tower := range towers {
		if !tower.Active {
			continue
		}
		wg.Add(1)
		go func(t viewshed.Tower, row, col int) {
			defer wg.Done()
			mask := viewshed.TowerMask(ctx, gen.Grid, gen.DSM, row, col, t.HeightMastM, t.HeightRxM, t.RadiusMaxM, curvature)
			mu.Lock()
			masks = append(masks, mask)
			mu.Unlock()
		}(tower, rows[i], cols[i])
	}
	wg.Wait()
	sum := viewshed.SumMasks(gen.Grid.CellCount(), masks...)
	return sum, time.Since(start)
}

type viewshedRequest struct {
	EarthCurvature bool         `json:"earth_curvature"`
	Towers         []towerInput `json:"towers"`
}

func (a *API) handleViewshedCompute(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	var req viewshedRequest
	if !a.decodeJSON(w, r, &req) {
		return
	}
	towers, rows, cols, ok := a.resolveTowers(w, req.Towers)
	if !ok {
		return
	}
	mask, duration := a.computeMask(r.Context(), towers, rows, cols, req.EarthCurvature)
	if r.Context().Err() != nil {
		return // the client cancelled; discard the response
	}
	result := metrics.Compute(mask, a.Gen.Index, duration)
	payload, err := json.Marshal(result)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "Could not encode metrics.")
		return
	}
	body, err := vsh1.Pack(payload, mask)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "Could not pack VSH1.")
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	_, _ = w.Write(body)
}

type pointInput struct {
	UTMX float64 `json:"utm_x"`
	UTMY float64 `json:"utm_y"`
}

type profileRequest struct {
	From           pointInput `json:"from"`
	HeightTxM      float64    `json:"height_tx_m"`
	RadiusMaxM     float64    `json:"radius_max_m"`
	To             pointInput `json:"to"`
	HeightRxM      float64    `json:"height_rx_m"`
	EarthCurvature bool       `json:"earth_curvature"`
	Samples        *int       `json:"samples"`
}

func (a *API) handleProfile(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	var req profileRequest
	if !a.decodeJSON(w, r, &req) {
		return
	}
	samples := 0
	if req.Samples != nil {
		samples = *req.Samples
	}
	result, err := viewshed.ComputeProfile(a.Gen.Grid, a.Gen.DEM, a.Gen.DSM, viewshed.ProfileRequest{
		FromX: req.From.UTMX, FromY: req.From.UTMY, HeightTxM: req.HeightTxM,
		ToX: req.To.UTMX, ToY: req.To.UTMY, HeightRxM: req.HeightRxM,
		RadiusMaxM: req.RadiusMaxM, Curvature: req.EarthCurvature, Samples: samples,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type buildingResponse struct {
	store.Building
	CellIndices []uint32 `json:"cell_indices"`
}

func (a *API) handleBuilding(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Building id must be a positive integer.")
		return
	}
	building, found, err := a.Store.Building(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Buildings are unavailable.")
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "not_found", "Building not found.")
		return
	}
	cells := []uint32{}
	for _, entry := range a.Gen.Index.Buildings {
		if entry.ID == uint32(id) {
			cells = entry.Cells
			break
		}
	}
	writeJSON(w, http.StatusOK, buildingResponse{Building: building, CellIndices: cells})
}

func (a *API) handleScenariosList(w http.ResponseWriter, r *http.Request) {
	scenarios, err := a.Store.Scenarios(r.Context())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Scenarios are unavailable.")
		return
	}
	writeJSON(w, http.StatusOK, scenarios)
}

type scenarioRequest struct {
	Name           string          `json:"name"`
	Description    string          `json:"description"`
	EarthCurvature bool            `json:"earth_curvature"`
	Towers         []towerInput    `json:"towers"`
	Summary        json.RawMessage `json:"summary"`
}

type scenarioResponse struct {
	Scenario store.Scenario `json:"scenario"`
	Metrics  metrics.Metrics `json:"metrics"`
}

func (a *API) handleScenarioCreate(w http.ResponseWriter, r *http.Request) {
	if !a.requireAnalysis(w) {
		return
	}
	var req scenarioRequest
	if !a.decodeJSON(w, r, &req) {
		return
	}
	if req.Name == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "Scenario name is required.")
		return
	}
	towers, rows, cols, ok := a.resolveTowers(w, req.Towers)
	if !ok {
		return
	}
	mask, duration := a.computeMask(r.Context(), towers, rows, cols, req.EarthCurvature)
	result := metrics.Compute(mask, a.Gen.Index, duration)
	summary, err := json.Marshal(result)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", "Could not encode metrics.")
		return
	}
	persisted := make([]store.ScenarioTower, 0, len(towers))
	for _, tower := range towers {
		persisted = append(persisted, store.ScenarioTower{
			Name: tower.Name, UTMX: tower.UTMX, UTMY: tower.UTMY, HeightMastM: tower.HeightMastM,
			RadiusMaxM: tower.RadiusMaxM, HeightRxM: tower.HeightRxM, Active: tower.Active,
		})
	}
	scenario, err := a.Store.CreateScenario(r.Context(), store.ScenarioCreate{
		Name: req.Name, Description: req.Description, EarthCurvature: req.EarthCurvature,
		Towers: persisted, MetricsSummary: summary,
	})
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Could not save the scenario.")
		return
	}
	writeJSON(w, http.StatusCreated, scenarioResponse{Scenario: scenario, Metrics: result})
}

func (a *API) handleScenarioDelete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !validUUID(id) {
		writeError(w, http.StatusBadRequest, "invalid_request", "Scenario id must be a UUID.")
		return
	}
	deleted, err := a.Store.DeleteScenario(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Could not delete the scenario.")
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "not_found", "Scenario not found.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func validUUID(value string) bool {
	if len(value) != 36 {
		return false
	}
	for i, ch := range value {
		switch i {
		case 8, 13, 18, 23:
			if ch != '-' {
				return false
			}
		default:
			if !(ch >= '0' && ch <= '9' || ch >= 'a' && ch <= 'f' || ch >= 'A' && ch <= 'F') {
				return false
			}
		}
	}
	return true
}

func (a *API) handleCategories(w http.ResponseWriter, r *http.Request) {
	categories, err := a.Store.Categories(r.Context())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Categories are unavailable.")
		return
	}
	writeJSON(w, http.StatusOK, categories)
}

func (a *API) handlePlacesList(w http.ResponseWriter, r *http.Request) {
	category := r.URL.Query().Get("category")
	query := r.URL.Query().Get("q")
	places, err := a.Store.Places(r.Context(), category, query)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Places are unavailable.")
		return
	}
	writeJSON(w, http.StatusOK, places)
}

// boundsWGS84 returns [minLon, minLat, maxLon, maxLat] or ok=false without a generation.
func (a *API) boundsWGS84() ([]float64, bool) {
	if a.Gen == nil {
		return nil, false
	}
	raw, ok := a.Gen.SpatialConfig["bounds_wgs84"].([]any)
	if !ok || len(raw) != 4 {
		return nil, false
	}
	bounds := make([]float64, 4)
	for i, value := range raw {
		number, ok := value.(float64)
		if !ok {
			return nil, false
		}
		bounds[i] = number
	}
	return bounds, true
}

// resolvePosition validates a WGS84 point against the AOI bbox and the DEM domain.
func (a *API) resolvePosition(lon, lat float64) (store.Position, int, string) {
	if math.IsNaN(lon) || math.IsInf(lon, 0) || math.IsNaN(lat) || math.IsInf(lat, 0) {
		return store.Position{}, http.StatusBadRequest, "lon and lat must be finite."
	}
	bounds, ok := a.boundsWGS84()
	if !ok {
		return store.Position{}, http.StatusServiceUnavailable, "The dataset is unavailable."
	}
	if lon < bounds[0] || lon > bounds[2] || lat < bounds[1] || lat > bounds[3] {
		return store.Position{}, http.StatusBadRequest, "The point is outside the study bounding box."
	}
	utmX, utmY := geodesy.Forward(lon, lat)
	elev, ok := a.Gen.InterpolateDEM(utmX, utmY)
	if !ok {
		return store.Position{}, http.StatusBadRequest, "The point is outside the DEM domain or has no interpolation support."
	}
	return store.Position{Lon: lon, Lat: lat, UTMX: utmX, UTMY: utmY, ElevMsnm: elev}, 0, ""
}

type placeCreateRequest struct {
	Name        string  `json:"name"`
	CategoryID  int     `json:"category_id"`
	Description string  `json:"description"`
	UsefulData  string  `json:"useful_data"`
	Lon         float64 `json:"lon"`
	Lat         float64 `json:"lat"`
}

func (a *API) handlePlaceCreate(w http.ResponseWriter, r *http.Request) {
	var req placeCreateRequest
	if !a.decodeJSON(w, r, &req) {
		return
	}
	if req.Name == "" || req.Description == "" || req.UsefulData == "" || req.CategoryID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "name, category_id, description and useful_data are required.")
		return
	}
	position, status, message := a.resolvePosition(req.Lon, req.Lat)
	if status != 0 {
		if status == http.StatusServiceUnavailable {
			writeError(w, status, "dataset_unavailable", message)
		} else {
			writeError(w, status, "invalid_request", message)
		}
		return
	}
	place, err := a.Store.CreatePlace(r.Context(), store.PlaceCreate{
		Name: req.Name, CategoryID: req.CategoryID, Description: req.Description,
		UsefulData: req.UsefulData, Position: position,
	})
	if errors.Is(err, store.ErrCategoryNotFound) {
		writeError(w, http.StatusBadRequest, "invalid_request", "The category does not exist.")
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Could not create the place.")
		return
	}
	writeJSON(w, http.StatusCreated, place)
}

type placeUpdateRequest struct {
	Name        *string  `json:"name"`
	CategoryID  *int     `json:"category_id"`
	Description *string  `json:"description"`
	UsefulData  *string  `json:"useful_data"`
	Lon         *float64 `json:"lon"`
	Lat         *float64 `json:"lat"`
}

func (a *API) handlePlaceUpdate(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Place id must be a positive integer.")
		return
	}
	var req placeUpdateRequest
	if !a.decodeJSON(w, r, &req) {
		return
	}
	if req.Name == nil || req.CategoryID == nil || req.Description == nil || req.UsefulData == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "name, category_id, description and useful_data are required.")
		return
	}
	if *req.Name == "" || *req.Description == "" || *req.UsefulData == "" || *req.CategoryID <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "name, category_id, description and useful_data are required.")
		return
	}
	existing, found, err := a.Store.Place(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Places are unavailable.")
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "not_found", "Place not found.")
		return
	}

	finalLon, finalLat := existing.Lon, existing.Lat
	if req.Lon != nil {
		finalLon = *req.Lon
	}
	if req.Lat != nil {
		finalLat = *req.Lat
	}
	positionChanged := finalLon != existing.Lon || finalLat != existing.Lat

	update := store.PlaceUpdate{
		Name: *req.Name, CategoryID: *req.CategoryID,
		Description: *req.Description, UsefulData: *req.UsefulData,
	}
	if positionChanged {
		position, status, message := a.resolvePosition(finalLon, finalLat)
		if status != 0 {
			if status == http.StatusServiceUnavailable {
				writeError(w, status, "dataset_unavailable", message)
			} else {
				writeError(w, status, "invalid_request", message)
			}
			return
		}
		update.Position = &position
	}

	place, found, err := a.Store.UpdatePlace(r.Context(), id, update)
	if errors.Is(err, store.ErrCategoryNotFound) {
		writeError(w, http.StatusBadRequest, "invalid_request", "The category does not exist.")
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Could not update the place.")
		return
	}
	if !found {
		writeError(w, http.StatusNotFound, "not_found", "Place not found.")
		return
	}
	writeJSON(w, http.StatusOK, place)
}

func (a *API) handlePlaceDelete(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Place id must be a positive integer.")
		return
	}
	deleted, err := a.Store.DeletePlace(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", "Could not delete the place.")
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "not_found", "Place not found.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
