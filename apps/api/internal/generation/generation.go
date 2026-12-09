// Package generation loads and validates the published Phase 1 generation.
package generation

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"

	"ojo-del-valle/api/internal/grid"
)

// Generation is the validated in-memory form of the published dataset.
type Generation struct {
	Dir             string
	Grid            grid.Grid
	SpatialConfig   map[string]any
	DEM             []float32
	DSM             []float32
	Index           Index
	DatasetID       string
	Tier            string
	AnalyticalReady bool
}

type manifest struct {
	DatasetID       string                    `json:"dataset_id"`
	Tier            string                    `json:"tier"`
	AnalyticalReady bool                      `json:"analytical_ready"`
	Assets          map[string]manifestAsset  `json:"assets"`
}

type manifestAsset struct {
	Path      string `json:"path"`
	SizeBytes int64  `json:"size_bytes"`
	SHA256    string `json:"sha256"`
}

// Load reads and validates spatial_config.json, dem.bin, dsm.bin, metrics_index.bin
// and dataset_manifest.json (including asset hashes) from dir.
func Load(dir string) (*Generation, error) {
	cfgRaw, err := os.ReadFile(filepath.Join(dir, "spatial_config.json"))
	if err != nil {
		return nil, err
	}
	var cfg map[string]any
	if err := json.Unmarshal(cfgRaw, &cfg); err != nil {
		return nil, fmt.Errorf("spatial_config.json: %w", err)
	}
	g, err := grid.FromSpatialConfig(cfg)
	if err != nil {
		return nil, err
	}
	cellCount := g.CellCount()

	dem, err := readGrid(filepath.Join(dir, "dem.bin"), cellCount, "dem.bin")
	if err != nil {
		return nil, err
	}
	dsm, err := readGrid(filepath.Join(dir, "dsm.bin"), cellCount, "dsm.bin")
	if err != nil {
		return nil, err
	}
	for i := range dem {
		if dsm[i] < dem[i] {
			return nil, fmt.Errorf("DSM[%d]=%v < DEM[%d]=%v", i, dsm[i], i, dem[i])
		}
	}

	idxRaw, err := os.ReadFile(filepath.Join(dir, "metrics_index.bin"))
	if err != nil {
		return nil, err
	}
	index, err := ParseIndex(idxRaw, cellCount)
	if err != nil {
		return nil, err
	}

	manRaw, err := os.ReadFile(filepath.Join(dir, "dataset_manifest.json"))
	if err != nil {
		return nil, err
	}
	var man manifest
	if err := json.Unmarshal(manRaw, &man); err != nil {
		return nil, fmt.Errorf("dataset_manifest.json: %w", err)
	}
	if man.DatasetID == "" {
		return nil, fmt.Errorf("dataset_manifest.json: missing dataset_id")
	}
	for name, asset := range man.Assets {
		if err := verifyAsset(dir, name, asset); err != nil {
			return nil, err
		}
	}
	tier := man.Tier
	if tier == "" {
		tier = "analytical"
	}

	return &Generation{
		Dir:             dir,
		Grid:            g,
		SpatialConfig:   cfg,
		DEM:             dem,
		DSM:             dsm,
		Index:           index,
		DatasetID:       man.DatasetID,
		Tier:            tier,
		AnalyticalReady: man.AnalyticalReady,
	}, nil
}

// InterpolateDEM bilinearly samples the DEM at a UTM point (places elevation).
func (gen *Generation) InterpolateDEM(x, y float64) (float64, bool) {
	if _, _, ok := gen.Grid.UTMToCell(x, y); !ok {
		return 0, false
	}
	g := gen.Grid
	u := (x-g.MinX)/g.Pixel - 0.5
	v := (g.MaxY-y)/g.Pixel - 0.5
	c0 := int(math.Floor(u))
	r0 := int(math.Floor(v))
	fx := u - float64(c0)
	fy := v - float64(r0)
	clamp := func(value, max int) int {
		if value < 0 {
			return 0
		}
		if value > max {
			return max
		}
		return value
	}
	r1 := clamp(r0+1, g.Rows-1)
	c1 := clamp(c0+1, g.Cols-1)
	r0 = clamp(r0, g.Rows-1)
	c0 = clamp(c0, g.Cols-1)
	z00 := float64(gen.DEM[g.Index(r0, c0)])
	z01 := float64(gen.DEM[g.Index(r0, c1)])
	z10 := float64(gen.DEM[g.Index(r1, c0)])
	z11 := float64(gen.DEM[g.Index(r1, c1)])
	top := z00*(1-fx) + z01*fx
	bottom := z10*(1-fx) + z11*fx
	return top*(1-fy) + bottom*fy, true
}

func readGrid(path string, cellCount int, label string) ([]float32, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if len(raw) != cellCount*4 {
		return nil, fmt.Errorf("%s: expected %d bytes, got %d", label, cellCount*4, len(raw))
	}
	values := make([]float32, cellCount)
	for i := 0; i < cellCount; i++ {
		value := math.Float32frombits(binary.LittleEndian.Uint32(raw[4*i : 4*i+4]))
		if math.IsNaN(float64(value)) || math.IsInf(float64(value), 0) {
			return nil, fmt.Errorf("%s: non-finite value at index %d", label, i)
		}
		values[i] = value
	}
	return values, nil
}

func verifyAsset(dir, name string, asset manifestAsset) error {
	if asset.Path == "" {
		return fmt.Errorf("manifest asset %q has no path", name)
	}
	full := filepath.Join(dir, filepath.FromSlash(asset.Path))
	raw, err := os.ReadFile(full)
	if err != nil {
		return fmt.Errorf("manifest asset %q: %w", name, err)
	}
	if int64(len(raw)) != asset.SizeBytes {
		return fmt.Errorf("manifest asset %q size mismatch: expected %d, got %d", name, asset.SizeBytes, len(raw))
	}
	sum := sha256.Sum256(raw)
	if asset.SHA256 != "" && hex.EncodeToString(sum[:]) != asset.SHA256 {
		return fmt.Errorf("manifest asset %q sha256 mismatch", name)
	}
	return nil
}
