// Package viewshed implements the PRD section 4.2 line-of-sight oracle, the
// multi-tower mask reduction and the A->B profile.
package viewshed

import (
	"context"
	"fmt"
	"math"
	"runtime"
	"sync"

	"ojo-del-valle/api/internal/grid"
)

const (
	// earthRadiusM is the mean Earth radius used by the curvature correction.
	earthRadiusM = 6371000.0
	// refractionK is the standard 4/3 refraction coefficient.
	refractionK = 4.0 / 3.0
	// curvatureFactor is 1/(2*k*R).
	curvatureFactor = 1.0 / (2.0 * refractionK * earthRadiusM)
	// tieEpsilon detects corner-only contacts in the DDA traversal.
	tieEpsilon = 1e-12
	// MaxSamples bounds the optional profile graph samples.
	MaxSamples = 4096
)

// Curvature returns C(s) = s^2/(2kR) when enabled, else 0.
func Curvature(s float64, enabled bool) float64 {
	if !enabled {
		return 0
	}
	return s * s * curvatureFactor
}

// Crossing is one intermediate cell crossed by the segment between two cell
// centers, with S the horizontal distance from the transmitter to the midpoint
// of the crossing.
type Crossing struct {
	Row, Col int
	S        float64
}

// Crossings walks the segment between the centers of the two cells (Amanatides-Woo
// DDA), excluding both endpoint cells and contacts that only touch a corner.
func Crossings(g grid.Grid, fromRow, fromCol, toRow, toCol int) []Crossing {
	if fromRow == toRow && fromCol == toCol {
		return nil
	}
	u0, v0 := float64(fromCol)+0.5, float64(fromRow)+0.5
	u1, v1 := float64(toCol)+0.5, float64(toRow)+0.5
	du, dv := u1-u0, v1-v0
	dMeters := math.Hypot(du, dv) * g.Pixel

	cellR, cellC := fromRow, fromCol
	var tMaxU, tMaxV, tDeltaU, tDeltaV float64
	if du > 0 {
		tMaxU = (math.Floor(u0) + 1 - u0) / du
		tDeltaU = 1 / du
	} else if du < 0 {
		tMaxU = (math.Ceil(u0) - 1 - u0) / du
		tDeltaU = -1 / du
	} else {
		tMaxU, tDeltaU = math.Inf(1), math.Inf(1)
	}
	if dv > 0 {
		tMaxV = (math.Floor(v0) + 1 - v0) / dv
		tDeltaV = 1 / dv
	} else if dv < 0 {
		tMaxV = (math.Ceil(v0) - 1 - v0) / dv
		tDeltaV = -1 / dv
	} else {
		tMaxV, tDeltaV = math.Inf(1), math.Inf(1)
	}

	crossings := make([]Crossing, 0, 32)
	t := 0.0
	for {
		var tNext float64
		stepU, stepV := false, false
		switch {
		case math.Abs(tMaxU-tMaxV) <= tieEpsilon:
			// Corner-only contact: the two side cells are excluded.
			tNext = tMaxU
			stepU, stepV = true, true
		case tMaxU < tMaxV:
			tNext = tMaxU
			stepU = true
		default:
			tNext = tMaxV
			stepV = true
		}

		isEndpoint := (cellR == fromRow && cellC == fromCol) || (cellR == toRow && cellC == toCol)
		if tNext > t && !isEndpoint {
			crossings = append(crossings, Crossing{Row: cellR, Col: cellC, S: (t + tNext) / 2 * dMeters})
		}

		if stepU {
			tMaxU += tDeltaU
			if du > 0 {
				cellC++
			} else {
				cellC--
			}
		}
		if stepV {
			tMaxV += tDeltaV
			if dv > 0 {
				cellR++
			} else {
				cellR--
			}
		}
		t = tNext
		if (cellR == toRow && cellC == toCol) || t >= 1.0 {
			break
		}
	}
	return crossings
}

// Obstruction is the first intermediate cell that blocks the link.
type Obstruction struct {
	Row, Col int
	S        float64
}

// LOSResult is the oracle outcome for one A->B pair.
type LOSResult struct {
	Visible      bool
	Obstruction  *Obstruction
	MinClearance *float64
}

// Evaluate applies the PRD 4.2 rule between two cell centers.
func Evaluate(g grid.Grid, dsm []float32, fromRow, fromCol, toRow, toCol int, ztx, zrx float64, curvature bool) LOSResult {
	d := g.CenterDistance(fromRow, fromCol, toRow, toCol)
	if d == 0 {
		return LOSResult{Visible: true}
	}
	cD := Curvature(d, curvature)
	zDelta := zrx - cD - ztx
	minClearance := math.Inf(1)
	for _, crossing := range Crossings(g, fromRow, fromCol, toRow, toCol) {
		zComparison := ztx + zDelta*crossing.S/d
		zObstacle := float64(dsm[g.Index(crossing.Row, crossing.Col)]) - Curvature(crossing.S, curvature)
		clearance := zComparison - zObstacle
		if clearance < minClearance {
			minClearance = clearance
		}
		if zObstacle >= zComparison {
			value := clearOnce(minClearance)
			return LOSResult{
				Visible:      false,
				Obstruction:  &Obstruction{Row: crossing.Row, Col: crossing.Col, S: crossing.S},
				MinClearance: &value,
			}
		}
	}
	if math.IsInf(minClearance, 1) {
		return LOSResult{Visible: true}
	}
	value := clearOnce(minClearance)
	return LOSResult{Visible: true, MinClearance: &value}
}

func clearOnce(v float64) float64 { return v }

// Tower is a validated tower input (docs/02 section 7.1).
type Tower struct {
	ID          string
	Name        string
	UTMX        float64
	UTMY        float64
	HeightMastM float64
	RadiusMaxM  float64
	HeightRxM   float64
	Active      bool
}

// Cell resolves the tower to its grid cell after validating its inputs.
func (t Tower) Cell(g grid.Grid) (row, col int, err error) {
	for label, value := range map[string]float64{
		"utm_x": t.UTMX, "utm_y": t.UTMY, "height_mast_m": t.HeightMastM,
		"radius_max_m": t.RadiusMaxM, "height_rx_m": t.HeightRxM,
	} {
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return 0, 0, fmt.Errorf("tower %q: %s must be finite", t.ID, label)
		}
	}
	if t.HeightMastM < 0 || t.HeightRxM < 0 || t.RadiusMaxM <= 0 {
		return 0, 0, fmt.Errorf("tower %q: height_mast_m and height_rx_m must be >= 0 and radius_max_m > 0", t.ID)
	}
	row, col, ok := g.UTMToCell(t.UTMX, t.UTMY)
	if !ok {
		return 0, 0, fmt.Errorf("tower %q: position is outside the analysis grid", t.ID)
	}
	return row, col, nil
}

// TowerMask computes the 0/1 visibility mask for one tower using the optimized
// path. mask[index] == 1 when the destination cell center is visible from the
// tower cell center and within radius. The origin cell is always included.
//
// The optimized path is bit-identical to TowerMaskOracle (same masks, no cell
// flips) and about 16x faster at the 8 km stress radius, because it reuses the
// reference arithmetic while tracking the row-major linear index instead of
// recomputing g.Index at every DDA crossing and passing the already-computed
// center distance. See odd/tasks/fase7-motor-rendimiento.md.
func TowerMask(ctx context.Context, g grid.Grid, dsm []float32, txRow, txCol int, heightMast, heightRx, radius float64, curvature bool) []uint8 {
	cols, rows := g.Cols, g.Rows
	pixel, minX, maxY := g.Pixel, g.MinX, g.MaxY
	r2 := radius * radius
	mask := make([]uint8, cols*rows)
	tx := minX + (float64(txCol)+0.5)*pixel
	ty := maxY - (float64(txRow)+0.5)*pixel
	txIdx := txRow*cols + txCol
	ztx := float64(dsm[txIdx]) + heightMast
	mask[txIdx] = 1
	cf := curvatureFactor

	workers := runtime.NumCPU()
	if workers > rows {
		workers = rows
	}
	rowCh := make(chan int)
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for row := range rowCh {
				if ctx.Err() != nil {
					continue
				}
				cy := maxY - (float64(row)+0.5)*pixel
				dy := math.Abs(cy - ty)
				if dy > radius {
					continue
				}
				half := math.Sqrt(radius*radius - dy*dy)
				c0 := int(math.Floor((tx - half - minX) / pixel))
				c1 := int(math.Floor((tx + half - minX) / pixel))
				if c0 < 0 {
					c0 = 0
				}
				if c1 > cols-1 {
					c1 = cols - 1
				}
				rowBase := row * cols
				for col := c0; col <= c1; col++ {
					cx := minX + (float64(col)+0.5)*pixel
					dx := cx - tx
					dd2 := dx*dx + dy*dy
					if dd2 > r2 || dd2 == 0 {
						continue
					}
					idx := rowBase + col
					zrx := float64(dsm[idx]) + heightRx
					if visibleFast(g, dsm, txRow, txCol, row, col, ztx, zrx, curvature, cf, math.Sqrt(dd2)) {
						mask[idx] = 1
					}
				}
			}
		}()
	}
	for row := 0; row < rows; row++ {
		if ctx.Err() != nil {
			break
		}
		rowCh <- row
	}
	close(rowCh)
	wg.Wait()
	return mask
}

// visibleFast is the allocation-free line-of-sight decision used by TowerMask.
// It reproduces Evaluate(...).Visible exactly: identical DDA traversal, identical
// crossing midpoints and comparison arithmetic, only tracking the linear index
// and taking the precomputed center distance d. It returns false at the first
// blocking crossing.
func visibleFast(g grid.Grid, dsm []float32, fromRow, fromCol, toRow, toCol int, ztx, zrx float64, curvature bool, cf, d float64) bool {
	du := float64(toCol - fromCol)
	dv := float64(toRow - fromRow)
	dMeters := math.Hypot(du, dv) * g.Pixel
	var cD float64
	if curvature {
		cD = d * d * cf
	}
	zDelta := zrx - cD - ztx

	cols := g.Cols
	cellR, cellC := fromRow, fromCol
	lin := fromRow*cols + fromCol
	var tMaxU, tMaxV, tDeltaU, tDeltaV float64
	if du > 0 {
		tMaxU, tDeltaU = 0.5/du, 1/du
	} else if du < 0 {
		tMaxU, tDeltaU = 0.5/-du, 1/-du
	} else {
		tMaxU, tDeltaU = math.Inf(1), math.Inf(1)
	}
	if dv > 0 {
		tMaxV, tDeltaV = 0.5/dv, 1/dv
	} else if dv < 0 {
		tMaxV, tDeltaV = 0.5/-dv, 1/-dv
	} else {
		tMaxV, tDeltaV = math.Inf(1), math.Inf(1)
	}

	t := 0.0
	for {
		dt := tMaxU - tMaxV
		var tNext float64
		stepU, stepV := false, false
		if dt <= tieEpsilon && dt >= -tieEpsilon {
			tNext = tMaxU
			stepU, stepV = true, true
		} else if dt < 0 {
			tNext = tMaxU
			stepU = true
		} else {
			tNext = tMaxV
			stepV = true
		}

		// The from cell is the only endpoint reached inside the loop; the to cell
		// is excluded by the terminating condition below, matching Crossings.
		if !(cellR == fromRow && cellC == fromCol) {
			S := (t + tNext) * 0.5 * dMeters
			zComparison := ztx + zDelta*S/d
			var cS float64
			if curvature {
				cS = S * S * cf
			}
			if float64(dsm[lin])-cS >= zComparison {
				return false
			}
		}

		if stepU {
			tMaxU += tDeltaU
			if du > 0 {
				cellC++
				lin++
			} else {
				cellC--
				lin--
			}
		}
		if stepV {
			tMaxV += tDeltaV
			if dv > 0 {
				cellR++
				lin += cols
			} else {
				cellR--
				lin -= cols
			}
		}
		t = tNext
		if (cellR == toRow && cellC == toCol) || t >= 1.0 {
			break
		}
	}
	return true
}

// TowerMaskOracle computes the reference 0/1 visibility mask for one tower from
// the per-pair DDA oracle (Evaluate). It is the validation reference and is much
// slower than TowerMask; production code uses TowerMask.
func TowerMaskOracle(ctx context.Context, g grid.Grid, dsm []float32, txRow, txCol int, heightMast, heightRx, radius float64, curvature bool) []uint8 {
	mask := make([]uint8, g.CellCount())
	tx, ty := g.CellCenter(txRow, txCol)
	ztx := float64(dsm[g.Index(txRow, txCol)]) + heightMast
	mask[g.Index(txRow, txCol)] = 1

	workers := runtime.NumCPU()
	if workers > g.Rows {
		workers = g.Rows
	}
	rowCh := make(chan int)
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for row := range rowCh {
				if ctx.Err() != nil {
					continue
				}
				_, cy := g.CellCenter(row, 0)
				dy := math.Abs(cy - ty)
				if dy > radius {
					continue
				}
				half := math.Sqrt(radius*radius - dy*dy)
				c0 := int(math.Floor((tx - half - g.MinX) / g.Pixel))
				c1 := int(math.Floor((tx + half - g.MinX) / g.Pixel))
				if c0 < 0 {
					c0 = 0
				}
				if c1 > g.Cols-1 {
					c1 = g.Cols - 1
				}
				for col := c0; col <= c1; col++ {
					cx, _ := g.CellCenter(row, col)
					d := math.Hypot(cx-tx, cy-ty)
					if d > radius {
						continue
					}
					if d == 0 {
						continue
					}
					zrx := float64(dsm[g.Index(row, col)]) + heightRx
					if Evaluate(g, dsm, txRow, txCol, row, col, ztx, zrx, curvature).Visible {
						mask[g.Index(row, col)] = 1
					}
				}
			}
		}()
	}
	for row := 0; row < g.Rows; row++ {
		if ctx.Err() != nil {
			break
		}
		rowCh <- row
	}
	close(rowCh)
	wg.Wait()
	return mask
}

// SumMasks adds tower masks cell by cell, saturating at 5.
func SumMasks(cellCount int, masks ...[]uint8) []uint8 {
	sum := make([]uint8, cellCount)
	for _, mask := range masks {
		for i, value := range mask {
			if value == 0 {
				continue
			}
			if sum[i] < 5 {
				sum[i]++
			}
		}
	}
	return sum
}

// Endpoint is an effective profile extreme on a cell center.
type Endpoint struct {
	UTMX          float64 `json:"utm_x"`
	UTMY          float64 `json:"utm_y"`
	ElevationMsnm float64 `json:"elevation_msnm"`
}

// ObstructionPoint describes the first blocking cell in a profile.
type ObstructionPoint struct {
	Row       int     `json:"row"`
	Col       int     `json:"col"`
	UTMX      float64 `json:"utm_x"`
	UTMY      float64 `json:"utm_y"`
	DistanceM float64 `json:"distance_m"`
}

// Sample is one graph sample of the profile.
type Sample struct {
	DistM float64 `json:"dist_m"`
	DEMZ  float64 `json:"dem_z"`
	DSMZ  float64 `json:"dsm_z"`
	RayZ  float64 `json:"ray_z"`
}

// ProfileRequest is the validated input of POST /api/profile.
type ProfileRequest struct {
	FromX, FromY float64
	HeightTxM    float64
	ToX, ToY     float64
	HeightRxM    float64
	RadiusMaxM   float64
	Curvature    bool
	Samples      int
}

// ProfileResult is the POST /api/profile response payload.
type ProfileResult struct {
	EffectiveFrom    Endpoint            `json:"effective_from"`
	EffectiveTo      Endpoint            `json:"effective_to"`
	DistanceM        float64             `json:"distance_m"`
	WithinRadius     bool                `json:"within_radius"`
	Obstructed       bool                `json:"obstructed"`
	ObstructionPoint *ObstructionPoint    `json:"obstruction_point"`
	MinClearanceM    *float64            `json:"min_clearance_m"`
	Samples          []Sample            `json:"samples"`
}

// ComputeProfile evaluates the A->B link and the optional graph samples.
func ComputeProfile(g grid.Grid, dem, dsm []float32, req ProfileRequest) (ProfileResult, error) {
	if req.Samples < 0 || req.Samples > MaxSamples {
		return ProfileResult{}, fmt.Errorf("samples must be within [0,%d]", MaxSamples)
	}
	for label, value := range map[string]float64{
		"from.utm_x": req.FromX, "from.utm_y": req.FromY, "to.utm_x": req.ToX, "to.utm_y": req.ToY,
		"height_tx_m": req.HeightTxM, "height_rx_m": req.HeightRxM, "radius_max_m": req.RadiusMaxM,
	} {
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return ProfileResult{}, fmt.Errorf("%s must be finite", label)
		}
	}
	if req.HeightTxM < 0 || req.HeightRxM < 0 || req.RadiusMaxM <= 0 {
		return ProfileResult{}, fmt.Errorf("heights must be >= 0 and radius_max_m > 0")
	}
	fromRow, fromCol, ok := g.UTMToCell(req.FromX, req.FromY)
	if !ok {
		return ProfileResult{}, fmt.Errorf("from is outside the analysis grid")
	}
	toRow, toCol, ok := g.UTMToCell(req.ToX, req.ToY)
	if !ok {
		return ProfileResult{}, fmt.Errorf("to is outside the analysis grid")
	}

	ax, ay := g.CellCenter(fromRow, fromCol)
	bx, by := g.CellCenter(toRow, toCol)
	d := math.Hypot(bx-ax, by-ay)
	dsmFrom := float64(dsm[g.Index(fromRow, fromCol)])
	dsmTo := float64(dsm[g.Index(toRow, toCol)])
	ztx := dsmFrom + req.HeightTxM
	zrx := dsmTo + req.HeightRxM

	result := ProfileResult{
		EffectiveFrom: Endpoint{UTMX: ax, UTMY: ay, ElevationMsnm: ztx},
		EffectiveTo:   Endpoint{UTMX: bx, UTMY: by, ElevationMsnm: zrx},
		DistanceM:     d,
		WithinRadius:  d <= req.RadiusMaxM,
		Samples:       []Sample{},
	}
	los := Evaluate(g, dsm, fromRow, fromCol, toRow, toCol, ztx, zrx, req.Curvature)
	result.Obstructed = !los.Visible
	result.MinClearanceM = los.MinClearance
	if los.Obstruction != nil {
		ox, oy := g.CellCenter(los.Obstruction.Row, los.Obstruction.Col)
		result.ObstructionPoint = &ObstructionPoint{
			Row: los.Obstruction.Row, Col: los.Obstruction.Col,
			UTMX: ox, UTMY: oy, DistanceM: los.Obstruction.S,
		}
	}

	if req.Samples > 0 && d > 0 {
		cD := Curvature(d, req.Curvature)
		for i := 0; i < req.Samples; i++ {
			s := 0.0
			if req.Samples > 1 {
				s = d * float64(i) / float64(req.Samples-1)
			}
			px := ax + (bx-ax)*s/d
			py := ay + (by-ay)*s/d
			row, col, ok := g.UTMToCell(px, py)
			if !ok {
				continue
			}
			rayZ := ztx + (zrx-cD-ztx)*s/d + Curvature(s, req.Curvature)
			result.Samples = append(result.Samples, Sample{
				DistM: s,
				DEMZ:  float64(dem[g.Index(row, col)]),
				DSMZ:  float64(dsm[g.Index(row, col)]),
				RayZ:  rayZ,
			})
		}
	}
	return result, nil
}
