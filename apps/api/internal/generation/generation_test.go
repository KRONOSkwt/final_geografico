package generation

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"testing"
)

func buildIndex(buildings []BuildingCells, groups []PopGroup) []byte {
	out := []byte("IDX1")
	out = binary.LittleEndian.AppendUint32(out, uint32(len(buildings)))
	out = binary.LittleEndian.AppendUint32(out, uint32(len(groups)))
	for _, b := range buildings {
		out = binary.LittleEndian.AppendUint32(out, b.ID)
		out = binary.LittleEndian.AppendUint16(out, uint16(len(b.Cells)))
		for _, c := range b.Cells {
			out = binary.LittleEndian.AppendUint32(out, c)
		}
	}
	for _, g := range groups {
		out = binary.LittleEndian.AppendUint32(out, math.Float32bits(g.PerCell))
		out = binary.LittleEndian.AppendUint32(out, uint32(len(g.Cells)))
		for _, c := range g.Cells {
			out = binary.LittleEndian.AppendUint32(out, c)
		}
	}
	return out
}

func TestParseIndexValid(t *testing.T) {
	raw := buildIndex(
		[]BuildingCells{{ID: 1, Cells: []uint32{5, 1927}}, {ID: 2, Cells: []uint32{9}}},
		[]PopGroup{{PerCell: 10.5, Cells: []uint32{1927, 1928}}},
	)
	index, err := ParseIndex(raw, 921600)
	if err != nil {
		t.Fatalf("ParseIndex: %v", err)
	}
	if len(index.Buildings) != 2 || len(index.PopGroups) != 1 {
		t.Fatalf("unexpected counts: %+v", index)
	}
	if index.Buildings[0].ID != 1 || index.Buildings[0].Cells[1] != 1927 {
		t.Fatalf("unexpected building: %+v", index.Buildings[0])
	}
	if index.PopGroups[0].PerCell != 10.5 || len(index.PopGroups[0].Cells) != 2 {
		t.Fatalf("unexpected pop group: %+v", index.PopGroups[0])
	}
}

func TestParseIndexRejectsInvalid(t *testing.T) {
	valid := buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{5}}}, nil)
	cases := map[string][]byte{
		"bad magic":        append([]byte("XXXX"), valid[4:]...),
		"truncated header": valid[:8],
		"trailing bytes":   append(append([]byte{}, valid...), 0x00),
		"truncated cells":  valid[:len(valid)-1],
		"zero k":           buildIndex([]BuildingCells{{ID: 1, Cells: nil}}, nil),
		"duplicate id":     buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{5}}, {ID: 1, Cells: []uint32{6}}}, nil),
		"zero id":          buildIndex([]BuildingCells{{ID: 0, Cells: []uint32{5}}}, nil),
		"out of range":     buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{921600}}}, nil),
		"descending":       buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{7, 5}}}, nil),
		"duplicate cell":   buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{5, 5}}}, nil),
		"negative weight":  buildIndex(nil, []PopGroup{{PerCell: -1, Cells: []uint32{5}}}),
		"zero m":           buildIndex(nil, []PopGroup{{PerCell: 1, Cells: nil}}),
	}
	for name, raw := range cases {
		t.Run(name, func(t *testing.T) {
			if _, err := ParseIndex(raw, 921600); err == nil {
				t.Fatalf("%s: expected an error", name)
			}
		})
	}
}

func TestLoadSyntheticGeneration(t *testing.T) {
	dir := t.TempDir()
	rows, cols, pixel := 8, 6, 10.0
	cfg := map[string]any{
		"grid_rows": float64(rows), "grid_cols": float64(cols), "pixel_size_m": pixel,
		"utm_min_x": 1000.0, "utm_max_y": 2000.0,
		"origin_utm_x": 1000.0 + float64(cols)*pixel/2, "origin_utm_y": 2000.0 - float64(rows)*pixel/2,
		"z_base_msnm": 1750.0, "bounds_wgs84": []float64{-64.782, -21.588, -64.666, -21.48},
	}
	cfgRaw, _ := json.Marshal(cfg)
	write := func(name string, raw []byte) {
		if err := os.WriteFile(filepath.Join(dir, name), raw, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("spatial_config.json", cfgRaw)

	cellCount := rows * cols
	dem := make([]byte, cellCount*4)
	dsm := make([]byte, cellCount*4)
	for i := 0; i < cellCount; i++ {
		binary.LittleEndian.PutUint32(dem[4*i:], math.Float32bits(1800+float32(i)))
		binary.LittleEndian.PutUint32(dsm[4*i:], math.Float32bits(1800+float32(i)+5))
	}
	write("dem.bin", dem)
	write("dsm.bin", dsm)
	write("metrics_index.bin", buildIndex([]BuildingCells{{ID: 1, Cells: []uint32{3, 4}}}, []PopGroup{{PerCell: 2, Cells: []uint32{3}}}))

	assets := map[string]manifestAsset{}
	for _, name := range []string{"spatial_config.json", "dem.bin", "dsm.bin", "metrics_index.bin"} {
		raw, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		sum := sha256.Sum256(raw)
		assets[name] = manifestAsset{Path: name, SizeBytes: int64(len(raw)), SHA256: hex.EncodeToString(sum[:])}
	}
	manRaw, _ := json.Marshal(map[string]any{
		"dataset_id": "synthetic-001", "tier": "demo", "analytical_ready": false, "assets": assets,
	})
	write("dataset_manifest.json", manRaw)

	gen, err := Load(dir)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if gen.Grid.Rows != rows || gen.DatasetID != "synthetic-001" || gen.Tier != "demo" {
		t.Fatalf("unexpected generation: %+v", gen)
	}
	if len(gen.DEM) != cellCount || gen.DSM[0] != 1805 {
		t.Fatalf("unexpected arrays: dem=%d dsm0=%v", len(gen.DEM), gen.DSM[0])
	}
	if _, ok := gen.InterpolateDEM(1030, 1970); !ok {
		t.Fatal("interpolation inside the grid must be supported")
	}
	if _, ok := gen.InterpolateDEM(0, 0); ok {
		t.Fatal("interpolation outside the grid must be rejected")
	}

	// A corrupted asset hash must fail the load.
	write("dem.bin", append([]byte{}, dem...))
	tampered := append([]byte{}, dem...)
	tampered[0] ^= 0xFF
	write("dem.bin", tampered)
	if _, err := Load(dir); err == nil {
		t.Fatal("expected a hash mismatch error")
	}
}
