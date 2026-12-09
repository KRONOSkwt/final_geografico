// Package store defines the persistence contract and its PostGIS implementation.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

// ErrCategoryNotFound is returned when a place references a missing category.
var ErrCategoryNotFound = errors.New("category not found")

// Category is the docs/02 section 7.2 Category contract.
type Category struct {
	ID         int    `json:"id"`
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	ColorHex   string `json:"color_hex"`
	IconName   string `json:"icon_name"`
	PlaceCount int    `json:"place_count"`
}

// Place is the docs/02 section 7.2 Place contract.
type Place struct {
	ID           int       `json:"id"`
	Name         string    `json:"name"`
	CategoryID   int       `json:"category_id"`
	CategorySlug string    `json:"category_slug"`
	CategoryName string    `json:"category_name"`
	ColorHex     string    `json:"color_hex"`
	IconName     string    `json:"icon_name"`
	Description  string    `json:"description"`
	UsefulData   string    `json:"useful_data"`
	Lon          float64   `json:"lon"`
	Lat          float64   `json:"lat"`
	UTMX         float64   `json:"utm_x"`
	UTMY         float64   `json:"utm_y"`
	ElevMsnm     float64   `json:"elev_msnm"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// Position is a resolved place position (WGS84 + UTM + DEM elevation).
type Position struct {
	Lon      float64
	Lat      float64
	UTMX     float64
	UTMY     float64
	ElevMsnm float64
}

// PlaceCreate is a validated place insert.
type PlaceCreate struct {
	Name        string
	CategoryID  int
	Description string
	UsefulData  string
	Position    Position
}

// PlaceUpdate is a validated place edit; a nil Position keeps geometry and elevation.
type PlaceUpdate struct {
	Name        string
	CategoryID  int
	Description string
	UsefulData  string
	Position    *Position
}

// ScenarioTower is one persisted tower.
type ScenarioTower struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	UTMX        float64 `json:"utm_x"`
	UTMY        float64 `json:"utm_y"`
	HeightMastM float64 `json:"height_mast_m"`
	RadiusMaxM  float64 `json:"radius_max_m"`
	HeightRxM   float64 `json:"height_rx_m"`
	Active      bool    `json:"active"`
}

// Scenario is one saved scenario.
type Scenario struct {
	ID             string          `json:"id"`
	Name           string          `json:"name"`
	Description    *string         `json:"description"`
	EarthCurvature bool            `json:"earth_curvature"`
	MetricsSummary json.RawMessage `json:"metrics_summary"`
	CreatedAt      time.Time       `json:"created_at"`
	Towers         []ScenarioTower `json:"towers"`
}

// ScenarioCreate is a validated scenario insert.
type ScenarioCreate struct {
	Name           string
	Description    string
	EarthCurvature bool
	Towers         []ScenarioTower
	MetricsSummary []byte
}

// Building is the GET /api/buildings/:id database payload.
type Building struct {
	ID           int     `json:"id"`
	Name         *string `json:"name"`
	HeightM      float64 `json:"height_m"`
	Levels       *int    `json:"levels"`
	HeightSource string  `json:"height_source"`
	AreaM2       float64 `json:"area_m2"`
	CentroidX    float64 `json:"centroid_x"`
	CentroidY    float64 `json:"centroid_y"`
}

// Store is the persistence contract used by the HTTP layer.
type Store interface {
	Ping(ctx context.Context) error
	DatasetID(ctx context.Context) (string, error)

	Categories(ctx context.Context) ([]Category, error)
	Places(ctx context.Context, categorySlug, query string) ([]Place, error)
	Place(ctx context.Context, id int) (Place, bool, error)
	CreatePlace(ctx context.Context, in PlaceCreate) (Place, error)
	UpdatePlace(ctx context.Context, id int, in PlaceUpdate) (Place, bool, error)
	DeletePlace(ctx context.Context, id int) (bool, error)

	Scenarios(ctx context.Context) ([]Scenario, error)
	CreateScenario(ctx context.Context, in ScenarioCreate) (Scenario, error)
	DeleteScenario(ctx context.Context, id string) (bool, error)

	Building(ctx context.Context, id int) (Building, bool, error)
}
