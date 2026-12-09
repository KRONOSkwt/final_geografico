package metrics

import (
	"math"
	"testing"
	"time"

	"ojo-del-valle/api/internal/generation"
)

func TestCompute(t *testing.T) {
	mask := make([]uint8, 921600)
	// 10 cells covered once, 2 twice, 1 three times, 1 four times.
	for i := 0; i < 10; i++ {
		mask[i] = 1
	}
	mask[100], mask[101] = 2, 2
	mask[200] = 3
	mask[201] = 4

	index := generation.Index{
		Buildings: []generation.BuildingCells{
			{ID: 1, Cells: []uint32{5, 999}},    // covered
			{ID: 2, Cells: []uint32{500, 501}},  // not covered
			{ID: 3, Cells: []uint32{100}},       // covered
		},
		PopGroups: []generation.PopGroup{
			{PerCell: 10, Cells: []uint32{0, 500}},       // 10 covered of 20
			{PerCell: 2.5, Cells: []uint32{200, 201, 202}}, // 5 covered of 7.5
		},
	}

	m := Compute(mask, index, 5*time.Millisecond)
	if m.BuildingsCovered != 2 || m.BuildingsTotal != 3 {
		t.Fatalf("buildings = %d/%d, want 2/3", m.BuildingsCovered, m.BuildingsTotal)
	}
	if math.Abs(m.PopulationCovered-15) > 1e-9 || math.Abs(m.PopulationTotal-27.5) > 1e-9 {
		t.Fatalf("population = %v/%v, want 15/27.5", m.PopulationCovered, m.PopulationTotal)
	}
	if m.RedundancyCounts.Level1 != 10 || m.RedundancyCounts.Level2 != 2 ||
		m.RedundancyCounts.Level3Plus != 2 || m.RedundancyCounts.Level0 != 921600-14 {
		t.Fatalf("redundancy = %+v", m.RedundancyCounts)
	}
	if math.Abs(m.AreaCoveredKm2-14*CellAreaKm2) > 1e-12 {
		t.Fatalf("area = %v", m.AreaCoveredKm2)
	}
	if m.CoveragePct == nil || *m.CoveragePct <= 0 {
		t.Fatalf("coverage pct = %v", m.CoveragePct)
	}
	if m.TimingMs.Compute != 5 {
		t.Fatalf("compute timing = %v, want 5", m.TimingMs.Compute)
	}
}

func TestZeroDenominatorsProduceNil(t *testing.T) {
	mask := make([]uint8, 921600)
	m := Compute(mask, generation.Index{}, 0)
	if m.CoveragePct == nil || *m.CoveragePct != 0 {
		t.Fatalf("coverage pct must be 0 with an empty mask: %v", m.CoveragePct)
	}
	if m.BuildingsPct != nil {
		t.Fatalf("buildings pct must be nil with zero buildings: %v", m.BuildingsPct)
	}
	if m.PopulationPct != nil {
		t.Fatalf("population pct must be nil with zero population: %v", m.PopulationPct)
	}
	if m.AreaCoveredKm2 != 0 || m.BlindAreaKm2 != 144 {
		t.Fatalf("empty mask area = %v blind = %v", m.AreaCoveredKm2, m.BlindAreaKm2)
	}
}
