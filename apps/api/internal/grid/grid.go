// Package grid implements the canonical 960x960 UTM grid contract from docs/04 section 1.1.
package grid

import (
	"encoding/json"
	"fmt"
	"math"
)

// Grid is the canonical north-up EPSG:32720 analysis grid.
type Grid struct {
	Rows    int
	Cols    int
	Pixel   float64
	MinX    float64
	MaxY    float64
	OriginX float64
	OriginY float64
	ZBase   float64
}

// FromSpatialConfig builds a Grid from the parsed `spatial_config.json` payload.
func FromSpatialConfig(cfg map[string]any) (Grid, error) {
	rows, err := intField(cfg, "grid_rows")
	if err != nil {
		return Grid{}, err
	}
	cols, err := intField(cfg, "grid_cols")
	if err != nil {
		return Grid{}, err
	}
	pixel, err := floatField(cfg, "pixel_size_m")
	if err != nil {
		return Grid{}, err
	}
	minX, err := floatField(cfg, "utm_min_x")
	if err != nil {
		return Grid{}, err
	}
	maxY, err := floatField(cfg, "utm_max_y")
	if err != nil {
		return Grid{}, err
	}
	originX, err := floatField(cfg, "origin_utm_x")
	if err != nil {
		return Grid{}, err
	}
	originY, err := floatField(cfg, "origin_utm_y")
	if err != nil {
		return Grid{}, err
	}
	zBase, err := floatField(cfg, "z_base_msnm")
	if err != nil {
		return Grid{}, err
	}

	g := Grid{Rows: rows, Cols: cols, Pixel: pixel, MinX: minX, MaxY: maxY, OriginX: originX, OriginY: originY, ZBase: zBase}
	if err := g.Validate(); err != nil {
		return Grid{}, err
	}
	return g, nil
}

// Validate checks internal consistency of the grid geometry.
func (g Grid) Validate() error {
	if g.Rows <= 0 || g.Cols <= 0 {
		return fmt.Errorf("grid dimensions must be positive: %dx%d", g.Rows, g.Cols)
	}
	if !(g.Pixel > 0) || math.IsInf(g.Pixel, 0) || math.IsNaN(g.Pixel) {
		return fmt.Errorf("pixel size must be finite and positive")
	}
	for name, value := range map[string]float64{
		"utm_min_x": g.MinX, "utm_max_y": g.MaxY, "origin_utm_x": g.OriginX,
		"origin_utm_y": g.OriginY, "z_base_msnm": g.ZBase,
	} {
		if math.IsInf(value, 0) || math.IsNaN(value) {
			return fmt.Errorf("%s must be finite", name)
		}
	}
	if math.Abs(g.OriginX-(g.MinX+float64(g.Cols)*g.Pixel/2)) > 1e-3 {
		return fmt.Errorf("origin_utm_x is not the grid center")
	}
	return nil
}

// CellCount is the number of cells in the grid.
func (g Grid) CellCount() int { return g.Rows * g.Cols }

// MaxX is the eastern grid boundary.
func (g Grid) MaxX() float64 { return g.MinX + float64(g.Cols)*g.Pixel }

// MinY is the southern grid boundary.
func (g Grid) MinY() float64 { return g.MaxY - float64(g.Rows)*g.Pixel }

// CellCenter returns the UTM center of a cell.
func (g Grid) CellCenter(row, col int) (x, y float64) {
	return g.MinX + (float64(col)+0.5)*g.Pixel, g.MaxY - (float64(row)+0.5)*g.Pixel
}

// UTMToCell maps a UTM coordinate to its cell. Inside means
// minX <= x < maxX and minY < y <= maxY (docs/04 section 1.1).
func (g Grid) UTMToCell(x, y float64) (row, col int, ok bool) {
	if x < g.MinX || x >= g.MaxX() || y <= g.MinY() || y > g.MaxY {
		return 0, 0, false
	}
	col = int(math.Floor((x - g.MinX) / g.Pixel))
	row = int(math.Floor((g.MaxY - y) / g.Pixel))
	if row < 0 || row >= g.Rows || col < 0 || col >= g.Cols {
		return 0, 0, false
	}
	return row, col, true
}

// Index is the row-major linear index r*cols+c.
func (g Grid) Index(row, col int) int { return row*g.Cols + col }

// CenterDistance is the horizontal distance between two cell centers.
func (g Grid) CenterDistance(rowA, colA, rowB, colB int) float64 {
	ax, ay := g.CellCenter(rowA, colA)
	bx, by := g.CellCenter(rowB, colB)
	return math.Hypot(bx-ax, by-ay)
}

func intField(cfg map[string]any, key string) (int, error) {
	value, ok := cfg[key]
	if !ok {
		return 0, fmt.Errorf("spatial_config missing %q", key)
	}
	number, ok := value.(float64)
	if !ok || number != math.Trunc(number) || math.IsInf(number, 0) || math.IsNaN(number) {
		return 0, fmt.Errorf("spatial_config %q must be an integer", key)
	}
	return int(number), nil
}

func floatField(cfg map[string]any, key string) (float64, error) {
	value, ok := cfg[key]
	if !ok {
		return 0, fmt.Errorf("spatial_config missing %q", key)
	}
	switch number := value.(type) {
	case float64:
		return number, nil
	case json.Number:
		return number.Float64()
	default:
		return 0, fmt.Errorf("spatial_config %q must be a number", key)
	}
}
