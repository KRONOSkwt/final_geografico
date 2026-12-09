package viewshed

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"ojo-del-valle/api/internal/generation"
)

// realGenerationDir is the published Phase 1 output, relative to apps/api/internal/viewshed.
const realGenerationDir = "../../../../data/processed"

func loadRealGeneration(t *testing.T) *generation.Generation {
	t.Helper()
	if _, err := os.Stat(filepath.Join(realGenerationDir, "dataset_manifest.json")); err != nil {
		t.Skipf("real generation not available: %v", err)
	}
	gen, err := generation.Load(filepath.FromSlash(realGenerationDir))
	if err != nil {
		t.Fatalf("Load real generation: %v", err)
	}
	return gen
}

func TestRealGenerationViewshedAndProfile(t *testing.T) {
	gen := loadRealGeneration(t)
	if gen.Grid.Rows != 960 || gen.Grid.Cols != 960 || gen.DatasetID == "" {
		t.Fatalf("unexpected real generation: %dx%d dataset=%q", gen.Grid.Rows, gen.Grid.Cols, gen.DatasetID)
	}

	// The optimized path must be bit-identical to the oracle reference on the real
	// DSM at a bounded radius (fast to evaluate here; the 8 km equality is checked
	// by cmd/bench's -validate step).
	oracle := TowerMaskOracle(context.Background(), gen.Grid, gen.DSM, 480, 480, 30, 2, 400, true)
	fast := TowerMask(context.Background(), gen.Grid, gen.DSM, 480, 480, 30, 2, 400, true)
	flips := 0
	for i := range oracle {
		if oracle[i] != fast[i] {
			flips++
		}
	}
	if flips != 0 {
		t.Fatalf("optimized mask differs from the oracle in %d cells", flips)
	}

	// A bounded tower mask on the real DSM: fast, deterministic and non-trivial.
	mask := TowerMask(context.Background(), gen.Grid, gen.DSM, 480, 480, 30, 2, 200, true)
	if mask[gen.Grid.Index(480, 480)] != 1 {
		t.Fatal("origin must be covered")
	}
	covered := 0
	for _, value := range mask {
		covered += int(value)
	}
	if covered <= 1 {
		t.Fatalf("expected visible cells around the tower, got %d", covered)
	}
	again := TowerMask(context.Background(), gen.Grid, gen.DSM, 480, 480, 30, 2, 200, true)
	for i := range mask {
		if mask[i] != again[i] {
			t.Fatalf("non-deterministic mask at %d", i)
		}
	}

	// The documented measurement profile: (480,480) -> (720,720), 256 samples.
	ax, ay := gen.Grid.CellCenter(480, 480)
	bx, by := gen.Grid.CellCenter(720, 720)
	result, err := ComputeProfile(gen.Grid, gen.DEM, gen.DSM, ProfileRequest{
		FromX: ax, FromY: ay, HeightTxM: 30, ToX: bx, ToY: by, HeightRxM: 2,
		RadiusMaxM: 8000, Curvature: true, Samples: 256,
	})
	if err != nil {
		t.Fatalf("ComputeProfile: %v", err)
	}
	if len(result.Samples) != 256 {
		t.Fatalf("samples = %d, want 256", len(result.Samples))
	}
	if result.DistanceM <= 0 || !result.WithinRadius {
		t.Fatalf("unexpected profile extremes: %+v", result)
	}
	if result.Obstructed != (result.ObstructionPoint != nil) {
		t.Fatalf("obstructed flag and obstruction point disagree: %+v", result)
	}
}
