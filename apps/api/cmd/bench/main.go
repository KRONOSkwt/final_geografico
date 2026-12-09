// Command bench replays the documented measurement scenario (docs/04 section 3)
// against the published generation and records per-operation timings.
//
// It loads the real generation from disk (no database needed), warms up, runs a
// fixed number of repetitions of each operation, and reports median, p95 and max
// next to the PRD acceptance budget. The same code path the API handler uses is
// exercised so the numbers are representative.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"sync"
	"time"

	"ojo-del-valle/api/internal/generation"
	"ojo-del-valle/api/internal/grid"
	"ojo-del-valle/api/internal/metrics"
	"ojo-del-valle/api/internal/viewshed"
)

// Budget are the PRD acceptance limits in milliseconds (docs/04 section 3).
type budget struct {
	oneTowerMS float64
	fiveTower  float64
	profileMS  float64
	metricsMS  float64
}

var prdBudget = budget{oneTowerMS: 150, fiveTower: 400, profileMS: 20, metricsMS: 250}

type stats struct {
	MedianMS float64 `json:"median_ms"`
	P95MS    float64 `json:"p95_ms"`
	MaxMS    float64 `json:"max_ms"`
	BudgetMS float64 `json:"budget_ms"`
	Within   bool    `json:"within_budget"`
}

type result struct {
	DatasetID     string           `json:"dataset_id"`
	Tier          string           `json:"tier"`
	Analytical    bool             `json:"analytical_ready"`
	Reps          int              `json:"reps"`
	Warmup        int              `json:"warmup"`
	Hardware      string           `json:"hardware"`
	GoVersion     string           `json:"go_version"`
	OneTower      stats            `json:"one_tower"`
	FiveTowers    stats            `json:"five_towers"`
	Profile       stats            `json:"profile_256"`
	MetricsCross  stats            `json:"metrics_cross"`
	Validated     bool             `json:"validated_against_oracle"`
	Disagreements int              `json:"oracle_disagreements"`
	OracleMS      float64          `json:"oracle_one_tower_ms"`
	OneTowerExtra map[string]any   `json:"one_tower_result"`
	Scenarios     map[string]any   `json:"extra,omitempty"`
	StartedAt     time.Time        `json:"started_at"`
	ElapsedS      float64          `json:"elapsed_s"`
}

func main() {
	dataDir := flag.String("data", "data/processed", "published generation directory")
	reps := flag.Int("reps", 10, "measured repetitions per operation")
	warmup := flag.Int("warmup", 2, "warm-up repetitions per operation")
	strict := flag.Bool("strict", false, "exit non-zero when any operation exceeds its PRD budget")
	validate := flag.Bool("validate", true, "compare the optimized mask against the oracle reference")
	out := flag.String("json", "", "write the result JSON to this path (optional)")
	flag.Parse()

	gen, err := generation.Load(*dataDir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "bench: cannot load generation from %s: %v\n", *dataDir, err)
		os.Exit(2)
	}

	started := time.Now()
	res := result{
		DatasetID:  gen.DatasetID,
		Tier:       gen.Tier,
		Analytical: gen.AnalyticalReady,
		Reps:       *reps,
		Warmup:     *warmup,
		Hardware:   fmt.Sprintf("%s/%s (%d CPUs)", runtime.GOOS, runtime.GOARCH, runtime.NumCPU()),
		GoVersion:  runtime.Version(),
		StartedAt:  started,
		OneTowerExtra: map[string]any{},
		Scenarios:  map[string]any{},
	}

	g := gen.Grid
	// Canonical scenario (docs/04 section 3): 30 m mast, 2 m receiver, 8000 m
	// radius, curvature on. One tower at (480,480); five towers add the corners
	// (240,240),(240,720),(720,240),(720,720) in row,column order.
	one := towerAt(g, 480, 480)
	five := []viewshed.Tower{
		one,
		towerAt(g, 240, 240),
		towerAt(g, 240, 720),
		towerAt(g, 720, 240),
		towerAt(g, 720, 720),
	}

	ctx := context.Background()
	// A single warm run also captures the coverage numbers for the report.
	lastMask, lastDur := computeMask(ctx, gen, []viewshed.Tower{one}, true)
	lastMetrics := metrics.Compute(lastMask, gen.Index, lastDur)
	res.OneTowerExtra = map[string]any{
		"area_covered_km2":   lastMetrics.AreaCoveredKm2,
		"buildings_covered":  lastMetrics.BuildingsCovered,
		"population_covered": lastMetrics.PopulationCovered,
		"compute_ms":         lastMetrics.TimingMs.Compute,
		"metrics_ms":         lastMetrics.TimingMs.Metrics,
	}

	// Validate the optimized mask against the per-pair oracle at the scenario
	// radius: the two must agree cell by cell (docs/04 section 3).
	if *validate {
		row, col, err := one.Cell(g)
		if err != nil {
			fmt.Fprintf(os.Stderr, "bench: validation tower cell: %v\n", err)
			os.Exit(2)
		}
		oracleStart := time.Now()
		oracleMask := viewshed.TowerMaskOracle(ctx, g, gen.DSM, row, col, one.HeightMastM, one.HeightRxM, one.RadiusMaxM, true)
		res.OracleMS = msOf(time.Since(oracleStart))
		flips := 0
		for i := range oracleMask {
			if oracleMask[i] != lastMask[i] {
				flips++
			}
		}
		res.Validated = flips == 0
		res.Disagreements = flips
	}

	oneTimes, fiveTimes, metricTimes := benchMasks(ctx, gen, one, five, *warmup, *reps)
	res.OneTower = summarize(oneTimes, prdBudget.oneTowerMS)
	res.FiveTowers = summarize(fiveTimes, prdBudget.fiveTower)
	res.MetricsCross = summarize(metricTimes, prdBudget.metricsMS)

	profileTimes := benchProfile(gen, *warmup, *reps)
	res.Profile = summarize(profileTimes, prdBudget.profileMS)

	res.ElapsedS = time.Since(started).Seconds()

	printResult(res)
	if *out != "" {
		if err := writeJSON(*out, res); err != nil {
			fmt.Fprintf(os.Stderr, "bench: cannot write %s: %v\n", *out, err)
			os.Exit(2)
		}
		fmt.Printf("\nResult written to %s\n", *out)
	}

	if *strict && (!res.OneTower.Within || !res.FiveTowers.Within || !res.Profile.Within || !res.MetricsCross.Within || (*validate && !res.Validated)) {
		fmt.Fprintln(os.Stderr, "\nSTRICT: at least one operation exceeds its PRD budget or the mask disagrees with the oracle.")
		os.Exit(1)
	}
}

func towerAt(g grid.Grid, row, col int) viewshed.Tower {
	x, y := g.CellCenter(row, col)
	return viewshed.Tower{
		ID:          fmt.Sprintf("t-%d-%d", row, col),
		Name:        fmt.Sprintf("cell(%d,%d)", row, col),
		UTMX:        x,
		UTMY:        y,
		HeightMastM: 30,
		HeightRxM:   2,
		RadiusMaxM:  8000,
		Active:      true,
	}
}

// computeMask mirrors httpapi.API.computeMask: towers evaluate concurrently and
// the masks reduce to 0..5. It returns the summed mask and the compute duration.
func computeMask(ctx context.Context, gen *generation.Generation, towers []viewshed.Tower, curvature bool) ([]uint8, time.Duration) {
	start := time.Now()
	masks := make([][]uint8, 0, len(towers))
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, tower := range towers {
		if !tower.Active {
			continue
		}
		row, col, err := tower.Cell(gen.Grid)
		if err != nil {
			continue
		}
		wg.Add(1)
		go func(t viewshed.Tower, r, c int) {
			defer wg.Done()
			mask := viewshed.TowerMask(ctx, gen.Grid, gen.DSM, r, c, t.HeightMastM, t.HeightRxM, t.RadiusMaxM, curvature)
			mu.Lock()
			masks = append(masks, mask)
			mu.Unlock()
		}(tower, row, col)
	}
	wg.Wait()
	sum := viewshed.SumMasks(gen.Grid.CellCount(), masks...)
	return sum, time.Since(start)
}

func benchMasks(ctx context.Context, gen *generation.Generation, one viewshed.Tower, five []viewshed.Tower, warmup, reps int) (oneT, fiveT, metricT []float64) {
	for i := 0; i < warmup; i++ {
		mask, dur := computeMask(ctx, gen, []viewshed.Tower{one}, true)
		_ = metrics.Compute(mask, gen.Index, dur)
		_ = SumMaskOnly(ctx, gen, five)
	}
	for i := 0; i < reps; i++ {
		mask, dur := computeMask(ctx, gen, []viewshed.Tower{one}, true)
		oneT = append(oneT, msOf(dur))
		m2 := mask
		mStart := time.Now()
		_ = metrics.Compute(m2, gen.Index, dur)
		metricT = append(metricT, msOf(time.Since(mStart)))
	}
	for i := 0; i < reps; i++ {
		_, dur := computeMask(ctx, gen, five, true)
		fiveT = append(fiveT, msOf(dur))
	}
	return oneT, fiveT, metricT
}

// SumMaskOnly runs the five-tower reduction without retaining metrics, matching
// the view/VR path where only the mask is needed for a frame.
func SumMaskOnly(ctx context.Context, gen *generation.Generation, towers []viewshed.Tower) []uint8 {
	mask, _ := computeMask(ctx, gen, towers, true)
	return mask
}

func benchProfile(gen *generation.Generation, warmup, reps int) []float64 {
	fromRow, fromCol := 480, 480
	toRow, toCol := 720, 720
	ax, ay := gen.Grid.CellCenter(fromRow, fromCol)
	bx, by := gen.Grid.CellCenter(toRow, toCol)
	req := viewshed.ProfileRequest{
		FromX: ax, FromY: ay, HeightTxM: 30,
		ToX: bx, ToY: by, HeightRxM: 2,
		RadiusMaxM: 8000, Curvature: true, Samples: 256,
	}
	var times []float64
	for i := 0; i < warmup; i++ {
		_, _ = viewshed.ComputeProfile(gen.Grid, gen.DEM, gen.DSM, req)
	}
	for i := 0; i < reps; i++ {
		start := time.Now()
		_, _ = viewshed.ComputeProfile(gen.Grid, gen.DEM, gen.DSM, req)
		times = append(times, msOf(time.Since(start)))
	}
	return times
}

func summarize(times []float64, budgetMS float64) stats {
	if len(times) == 0 {
		return stats{BudgetMS: budgetMS}
	}
	sorted := append([]float64(nil), times...)
	sort.Float64s(sorted)
	median := sorted[len(sorted)/2]
	if len(sorted)%2 == 0 {
		median = (sorted[len(sorted)/2-1] + sorted[len(sorted)/2]) / 2
	}
	p95Index := int(math.Ceil(0.95*float64(len(sorted)))) - 1
	if p95Index < 0 {
		p95Index = 0
	}
	if p95Index >= len(sorted) {
		p95Index = len(sorted) - 1
	}
	return stats{
		MedianMS: round3(median),
		P95MS:    round3(sorted[p95Index]),
		MaxMS:    round3(sorted[len(sorted)-1]),
		BudgetMS: budgetMS,
		Within:   sorted[len(sorted)-1] <= budgetMS,
	}
}

func msOf(d time.Duration) float64 { return float64(d.Microseconds()) / 1000.0 }

func round3(v float64) float64 { return math.Round(v*1000) / 1000 }

func printResult(r result) {
	fmt.Printf("Ojo del Valle — replay benchmark\n")
	fmt.Printf("Dataset: %s (tier=%s analytical_ready=%v)\n", r.DatasetID, r.Tier, r.Analytical)
	fmt.Printf("Hardware: %s  %s\n", r.Hardware, r.GoVersion)
	fmt.Printf("Reps=%d warmup=%d\n\n", r.Reps, r.Warmup)
	fmt.Printf("%-22s %10s %10s %10s %10s %s\n", "operation", "median", "p95", "max", "budget", "within")
	printRow("viewshed 1 tower", r.OneTower)
	printRow("viewshed 5 towers", r.FiveTowers)
	printRow("profile 256 samples", r.Profile)
	printRow("metrics cross", r.MetricsCross)
	if r.DatasetID != "" {
		verdict := "MISMATCH"
		if r.Validated {
			verdict = "bit-identical"
		}
		fmt.Printf("\nOracle validation (1 tower, scenario radius): %s (%d disagreements; oracle %.1f ms)\n", verdict, r.Disagreements, r.OracleMS)
	}
	fmt.Printf("\nOne-tower coverage: %.3f km², %v buildings, %.0f population\n",
		r.OneTowerExtra["area_covered_km2"], r.OneTowerExtra["buildings_covered"], r.OneTowerExtra["population_covered"])
	fmt.Printf("Elapsed: %.1fs\n", r.ElapsedS)
}

func printRow(name string, s stats) {
	within := "YES"
	if !s.Within {
		within = "NO"
	}
	fmt.Printf("%-22s %10.3f %10.3f %10.3f %10.1f %s\n", name, s.MedianMS, s.P95MS, s.MaxMS, s.BudgetMS, within)
}

func writeJSON(path string, r result) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil && filepath.Dir(path) != "." {
		return err
	}
	payload, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(payload, '\n'), 0o644)
}
