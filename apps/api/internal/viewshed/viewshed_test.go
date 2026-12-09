package viewshed

import (
	"context"
	"math"
	"testing"

	"ojo-del-valle/api/internal/grid"
)

func testGrid(t *testing.T, rows, cols int, pixel float64) grid.Grid {
	t.Helper()
	g, err := grid.FromSpatialConfig(map[string]any{
		"grid_rows":    float64(rows),
		"grid_cols":    float64(cols),
		"pixel_size_m": pixel,
		"utm_min_x":    1000.0,
		"utm_max_y":    1000.0 + float64(rows)*pixel,
		"origin_utm_x": 1000.0 + float64(cols)*pixel/2,
		"origin_utm_y": 1000.0 + float64(rows)*pixel/2,
		"z_base_msnm":  0.0,
	})
	if err != nil {
		t.Fatalf("grid: %v", err)
	}
	return g
}

func flatDSM(g grid.Grid) []float32 {
	return make([]float32, g.CellCount())
}

func TestCrossingsStraightLine(t *testing.T) {
	g := testGrid(t, 3, 6, 10)
	crossings := Crossings(g, 1, 0, 1, 4)
	want := []Crossing{{Row: 1, Col: 1, S: 10}, {Row: 1, Col: 2, S: 20}, {Row: 1, Col: 3, S: 30}}
	if len(crossings) != len(want) {
		t.Fatalf("crossings = %+v, want %+v", crossings, want)
	}
	for i := range want {
		if crossings[i] != want[i] {
			t.Fatalf("crossing %d = %+v, want %+v", i, crossings[i], want[i])
		}
	}
}

func TestCrossingsCornerContactExcluded(t *testing.T) {
	g := testGrid(t, 4, 4, 10)
	// Diagonal from (0,0) to (2,2): passes exactly through corners (1,1) and (2,2).
	// Only the diagonal cell (1,1) is crossed; the side cells are corner-only contacts.
	crossings := Crossings(g, 0, 0, 2, 2)
	if len(crossings) != 1 {
		t.Fatalf("crossings = %+v, want exactly the diagonal cell", crossings)
	}
	if crossings[0].Row != 1 || crossings[0].Col != 1 {
		t.Fatalf("crossing = %+v, want (1,1)", crossings[0])
	}
	wantS := math.Hypot(20, 20) / 2
	if math.Abs(crossings[0].S-wantS) > 1e-9 {
		t.Fatalf("S = %v, want %v", crossings[0].S, wantS)
	}
}

func TestFlatTerrainIsVisible(t *testing.T) {
	g := testGrid(t, 10, 10, 10)
	dsm := flatDSM(g)
	if res := Evaluate(g, dsm, 0, 0, 9, 9, 5, 2, true); !res.Visible || res.Obstruction != nil {
		t.Fatalf("flat terrain must be visible: %+v", res)
	}
}

func TestWallBlocksAndEqualityBlocks(t *testing.T) {
	g := testGrid(t, 3, 6, 10)
	base := flatDSM(g)
	obstacle := g.Index(1, 2)

	blocked := append([]float32{}, base...)
	blocked[obstacle] = 20
	if res := Evaluate(g, blocked, 1, 0, 1, 4, 10, 10, false); res.Visible || res.Obstruction == nil {
		t.Fatalf("a 20 m wall must block: %+v", res)
	}

	lower := append([]float32{}, base...)
	lower[obstacle] = 9.9
	if res := Evaluate(g, lower, 1, 0, 1, 4, 10, 10, false); !res.Visible {
		t.Fatalf("a 9.9 m obstacle under a 10 m ray must not block: %+v", res)
	}

	equal := append([]float32{}, base...)
	equal[obstacle] = 10
	if res := Evaluate(g, equal, 1, 0, 1, 4, 10, 10, false); res.Visible {
		t.Fatal("equality must block")
	}
}

func TestEightKmLinkWithAndWithoutCurvature(t *testing.T) {
	// Documented case: 8 km link, both extremes at 130 m, 129.5 m obstacle at 2 km.
	g := testGrid(t, 3, 641, 12.5)
	dsm := flatDSM(g)
	dsm[g.Index(1, 160)] = 129.5 // 2000 m from the origin center

	if res := Evaluate(g, dsm, 1, 0, 1, 640, 130, 130, true); res.Visible {
		t.Fatalf("with curvature the 8 km link must be blocked: %+v", res)
	}
	if res := Evaluate(g, dsm, 1, 0, 1, 640, 130, 130, false); !res.Visible {
		t.Fatalf("without curvature the 8 km link must be visible: %+v", res)
	}
}

func TestProfileConsistency(t *testing.T) {
	g := testGrid(t, 40, 40, 10)
	dem := make([]float32, g.CellCount())
	dsm := make([]float32, g.CellCount())
	for i := range dem {
		dem[i] = 100
		dsm[i] = 100
	}
	dsm[g.Index(19, 10)] = 140 // a tall building in the middle of the A->B line

	base := ProfileRequest{
		FromX: 1005, FromY: 1205, HeightTxM: 10, ToX: 1305, ToY: 1205,
		HeightRxM: 2, RadiusMaxM: 500, Curvature: true, Samples: 0,
	}
	without, err := ComputeProfile(g, dem, dsm, base)
	if err != nil {
		t.Fatalf("profile: %v", err)
	}
	if !without.Obstructed || without.ObstructionPoint == nil {
		t.Fatalf("the building must obstruct the link: %+v", without)
	}
	if without.MinClearanceM == nil || *without.MinClearanceM > 0 {
		t.Fatalf("a blocked link has non-positive clearance: %+v", without.MinClearanceM)
	}
	if without.DistanceM != 300 {
		t.Fatalf("distance = %v, want 300", without.DistanceM)
	}
	if !without.WithinRadius {
		t.Fatal("300 m must be within a 500 m radius")
	}

	withSamples := base
	withSamples.Samples = 256
	sampled, err := ComputeProfile(g, dem, dsm, withSamples)
	if err != nil {
		t.Fatalf("profile: %v", err)
	}
	if len(sampled.Samples) != 256 {
		t.Fatalf("samples = %d, want 256", len(sampled.Samples))
	}
	if sampled.Obstructed != without.Obstructed || sampled.ObstructionPoint.Row != without.ObstructionPoint.Row {
		t.Fatal("sample count must not change the blocking decision")
	}
	first, last := sampled.Samples[0], sampled.Samples[len(sampled.Samples)-1]
	if math.Abs(first.RayZ-sampled.EffectiveFrom.ElevationMsnm) > 1e-9 ||
		math.Abs(last.RayZ-sampled.EffectiveTo.ElevationMsnm) > 1e-9 {
		t.Fatalf("ray_z endpoints must match the extreme elevations: %v %v", first.RayZ, last.RayZ)
	}

	adjacent := base
	adjacent.ToX, adjacent.ToY = 1005+10, 1205
	adj, err := ComputeProfile(g, dem, dsm, adjacent)
	if err != nil {
		t.Fatalf("profile: %v", err)
	}
	if adj.MinClearanceM != nil {
		t.Fatalf("adjacent cells have no intermediate crossings: %+v", adj.MinClearanceM)
	}

	if _, err := ComputeProfile(g, dem, dsm, ProfileRequest{
		FromX: 0, FromY: 0, ToX: 1305, ToY: 1205, HeightTxM: 1, HeightRxM: 1, RadiusMaxM: 100,
	}); err == nil {
		t.Fatal("an endpoint outside the grid must be rejected")
	}
}

func TestTowerMaskOriginRadiusAndDeterminism(t *testing.T) {
	g := testGrid(t, 40, 40, 10)
	dsm := flatDSM(g)
	radius := 25.0
	mask := TowerMask(context.Background(), g, dsm, 20, 20, 30, 2, radius, true)
	if mask[g.Index(20, 20)] != 1 {
		t.Fatal("origin must be included")
	}
	wantVisible := 1
	for row := 0; row < g.Rows; row++ {
		for col := 0; col < g.Cols; col++ {
			if row == 20 && col == 20 {
				continue
			}
			if g.CenterDistance(20, 20, row, col) <= radius {
				wantVisible++
			}
			if d := g.CenterDistance(20, 20, row, col); d > radius && mask[g.Index(row, col)] != 0 {
				t.Fatalf("cell (%d,%d) at %v m exceeds the radius", row, col, d)
			}
		}
	}
	count := 0
	for _, v := range mask {
		count += int(v)
	}
	if count != wantVisible {
		t.Fatalf("visible cells = %d, want %d (flat terrain)", count, wantVisible)
	}
	again := TowerMask(context.Background(), g, dsm, 20, 20, 30, 2, radius, true)
	for i := range mask {
		if mask[i] != again[i] {
			t.Fatalf("non-deterministic mask at %d", i)
		}
	}
}

func TestTowerMaskObstacleCastsShadow(t *testing.T) {
	g := testGrid(t, 40, 40, 10)
	dsm := flatDSM(g)
	dsm[g.Index(20, 22)] = 100 // wall east of the tower
	mask := TowerMask(context.Background(), g, dsm, 20, 20, 30, 2, 200, false)
	if mask[g.Index(20, 23)] != 0 {
		t.Fatal("the cell right behind the wall must be shadowed")
	}
	if mask[g.Index(20, 21)] != 1 {
		t.Fatal("the cell before the wall must be visible")
	}
}

func TestSingleCellAndRadiusBoundary(t *testing.T) {
	g := testGrid(t, 40, 40, 10)
	dsm := flatDSM(g)

	// Null span: the same cell has distance zero, no intermediate obstacle and no clearance.
	res := Evaluate(g, dsm, 20, 20, 20, 20, 10, 2, true)
	if !res.Visible || res.Obstruction != nil || res.MinClearance != nil {
		t.Fatalf("same-cell link = %+v", res)
	}

	// Radius boundary is inclusive by center distance: (20,22) is exactly 20 m away.
	if mask := TowerMask(context.Background(), g, dsm, 20, 20, 30, 2, 20, false); mask[g.Index(20, 22)] != 1 {
		t.Fatal("a destination at exactly the radius must be included")
	}
	if mask := TowerMask(context.Background(), g, dsm, 20, 20, 30, 2, 19.99, false); mask[g.Index(20, 22)] != 0 {
		t.Fatal("a destination beyond the radius must be excluded")
	}
}

func TestSumMasksSaturatesAtFive(t *testing.T) {
	masks := make([][]uint8, 6)
	for i := range masks {
		masks[i] = []uint8{1, 0, 1}
	}
	sum := SumMasks(3, masks...)
	if sum[0] != 5 {
		t.Fatalf("saturation = %d, want 5", sum[0])
	}
	if sum[1] != 0 {
		t.Fatalf("uncovered = %d, want 0", sum[1])
	}
}
