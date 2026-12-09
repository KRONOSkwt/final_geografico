package grid

import (
	"math"
	"testing"
)

func testGrid(t *testing.T) Grid {
	t.Helper()
	// Same asymmetric reference grid used by the ETL contract tests.
	g, err := FromSpatialConfig(map[string]any{
		"grid_rows":    float64(960),
		"grid_cols":    float64(960),
		"pixel_size_m": 12.5,
		"utm_min_x":    321234.5 - 6000.0,
		"utm_max_y":    7654321.25 + 6000.0,
		"origin_utm_x": 321234.5,
		"origin_utm_y": 7654321.25,
		"z_base_msnm":  1800.0,
	})
	if err != nil {
		t.Fatalf("FromSpatialConfig: %v", err)
	}
	return g
}

func TestCornersAndCenters(t *testing.T) {
	g := testGrid(t)
	cases := []struct {
		row, col int
		x, y     float64
	}{
		{0, 0, g.MinX + 6.25, g.MaxY - 6.25},
		{0, 959, g.MinX + 959*12.5 + 6.25, g.MaxY - 6.25},
		{959, 0, g.MinX + 6.25, g.MaxY - 959*12.5 - 6.25},
		{959, 959, g.MinX + 959*12.5 + 6.25, g.MaxY - 959*12.5 - 6.25},
	}
	// Edge midpoints share the same inverse contract.
	for _, c := range []struct{ row, col int }{{0, 480}, {959, 480}, {480, 0}, {480, 959}} {
		x, y := g.CellCenter(c.row, c.col)
		row, col, ok := g.UTMToCell(x, y)
		if !ok || row != c.row || col != c.col {
			t.Fatalf("edge inverse of (%d,%d) = (%d,%d,%v)", c.row, c.col, row, col, ok)
		}
	}

	for _, c := range cases {
		x, y := g.CellCenter(c.row, c.col)
		if math.Abs(x-c.x) > 1e-9 || math.Abs(y-c.y) > 1e-9 {
			t.Fatalf("center (%d,%d) = (%v,%v), want (%v,%v)", c.row, c.col, x, y, c.x, c.y)
		}
		row, col, ok := g.UTMToCell(x, y)
		if !ok || row != c.row || col != c.col {
			t.Fatalf("inverse of (%d,%d) = (%d,%d,%v)", c.row, c.col, row, col, ok)
		}
		if got, want := g.Index(c.row, c.col), c.row*960+c.col; got != want {
			t.Fatalf("index(%d,%d) = %d, want %d", c.row, c.col, got, want)
		}
	}
}

func TestSemiOpenEdgesAndOutOfDomain(t *testing.T) {
	g := testGrid(t)
	midRow, midCol := 480, 480
	_, cy := g.CellCenter(midRow, midCol)

	// x == maxX is outside; x just below is inside.
	if _, _, ok := g.UTMToCell(g.MaxX(), cy); ok {
		t.Fatal("x == maxX must be outside")
	}
	if _, _, ok := g.UTMToCell(g.MaxX()-1e-6, cy); !ok {
		t.Fatal("x just below maxX must be inside")
	}
	// y == minY is outside; y just above is inside.
	if _, _, ok := g.UTMToCell(g.OriginX, g.MinY()); ok {
		t.Fatal("y == minY must be outside")
	}
	if _, _, ok := g.UTMToCell(g.OriginX, g.MinY()+1e-6); !ok {
		t.Fatal("y just above minY must be inside")
	}
	// y == maxY and x == minX are inside.
	if _, _, ok := g.UTMToCell(g.MinX, g.MaxY); !ok {
		t.Fatal("corner (minX,maxY) must be inside")
	}
	// Way outside.
	if _, _, ok := g.UTMToCell(0, 0); ok {
		t.Fatal("far outside must be rejected")
	}
}

func TestValidateRejectsInconsistentConfig(t *testing.T) {
	_, err := FromSpatialConfig(map[string]any{
		"grid_rows":    float64(10),
		"grid_cols":    float64(10),
		"pixel_size_m": 12.5,
		"utm_min_x":    0.0,
		"utm_max_y":    100.0,
		"origin_utm_x": 999.0, // not the grid center
		"origin_utm_y": 50.0,
		"z_base_msnm":  0.0,
	})
	if err == nil {
		t.Fatal("expected an error for a non-centered origin")
	}
}
